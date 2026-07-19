use cosmwasm_std::{
    entry_point, to_json_binary, Binary, Deps, DepsMut, Env, MessageInfo, Response, StdResult,
};
use cw2::set_contract_version;

use crate::error::ContractError;
use crate::msg::{ConfigResponse, ExecuteMsg, InstantiateMsg, QueryMsg};
use crate::state::{Config, PreviousRoot, CONFIG, CURRENT_ROOT, EPOCH, NULLIFIERS, PREVIOUS_ROOT};

const CONTRACT_NAME: &str = "crates.io:noirlend-registry";
const CONTRACT_VERSION: &str = env!("CARGO_PKG_VERSION");

const DEFAULT_ROOT_GRACE_SECONDS: u64 = 3600;

// ── Validación de formato hex (raíces y nullifiers) ─────────────────

/// Normaliza a "0x" + 64 hex minúsculas; rechaza cualquier otro formato.
fn normalize_hex32(value: &str) -> Result<String, String> {
    let lower = value.to_lowercase();
    let Some(body) = lower.strip_prefix("0x") else {
        return Err("debe comenzar con 0x".to_string());
    };
    if body.len() != 64 {
        return Err(format!("longitud {} != 64 hex", body.len()));
    }
    if !body.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("contiene caracteres no-hex".to_string());
    }
    if body.bytes().all(|b| b == b'0') {
        return Err("la raiz/nullifier cero no es valida".to_string());
    }
    Ok(lower)
}

// ── Entry points ────────────────────────────────────────────────────

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(
    deps: DepsMut,
    _env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    set_contract_version(deps.storage, CONTRACT_NAME, CONTRACT_VERSION)?;

    let root = normalize_hex32(&msg.initial_root)
        .map_err(|reason| ContractError::InvalidRoot { reason })?;
    let issuer = deps.api.addr_validate(&msg.issuer)?;

    CONFIG.save(
        deps.storage,
        &Config {
            admin: info.sender.clone(),
            issuer,
            gateway: None,
            root_grace_period_seconds: msg
                .root_grace_period_seconds
                .unwrap_or(DEFAULT_ROOT_GRACE_SECONDS),
        },
    )?;
    CURRENT_ROOT.save(deps.storage, &root)?;
    EPOCH.save(deps.storage, &msg.initial_epoch)?;

    Ok(Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("root", root)
        .add_attribute("epoch", msg.initial_epoch.to_string()))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    match msg {
        ExecuteMsg::UpdateMerkleRoot { new_root } => update_merkle_root(deps, env, info, new_root),
        ExecuteMsg::AdvanceEpoch {} => advance_epoch(deps, info),
        ExecuteMsg::ConsumeNullifier { nullifier, epoch } => {
            consume_nullifier(deps, info, nullifier, epoch)
        }
        ExecuteMsg::SetGateway { gateway } => set_gateway(deps, info, gateway),
        ExecuteMsg::UpdateConfig { issuer, admin } => update_config(deps, info, issuer, admin),
    }
}

fn update_merkle_root(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    new_root: String,
) -> Result<Response, ContractError> {
    let config = CONFIG.load(deps.storage)?;
    if info.sender != config.issuer {
        return Err(ContractError::Unauthorized {
            role: "issuer".to_string(),
        });
    }
    let new_root =
        normalize_hex32(&new_root).map_err(|reason| ContractError::InvalidRoot { reason })?;

    let old_root = CURRENT_ROOT.load(deps.storage)?;
    let valid_until = env.block.time.seconds() + config.root_grace_period_seconds;
    PREVIOUS_ROOT.save(
        deps.storage,
        &PreviousRoot {
            root: old_root.clone(),
            valid_until,
        },
    )?;
    CURRENT_ROOT.save(deps.storage, &new_root)?;

    Ok(Response::new()
        .add_attribute("action", "update_merkle_root")
        .add_attribute("new_root", new_root)
        .add_attribute("previous_root", old_root)
        .add_attribute("previous_valid_until", valid_until.to_string()))
}

fn advance_epoch(deps: DepsMut, info: MessageInfo) -> Result<Response, ContractError> {
    let config = CONFIG.load(deps.storage)?;
    if info.sender != config.issuer {
        return Err(ContractError::Unauthorized {
            role: "issuer".to_string(),
        });
    }
    let epoch = EPOCH.load(deps.storage)? + 1;
    EPOCH.save(deps.storage, &epoch)?;
    Ok(Response::new()
        .add_attribute("action", "advance_epoch")
        .add_attribute("epoch", epoch.to_string()))
}

fn consume_nullifier(
    deps: DepsMut,
    info: MessageInfo,
    nullifier: String,
    epoch: u64,
) -> Result<Response, ContractError> {
    let config = CONFIG.load(deps.storage)?;
    let Some(gateway) = config.gateway else {
        return Err(ContractError::GatewayNotSet {});
    };
    if info.sender != gateway {
        return Err(ContractError::Unauthorized {
            role: "gateway".to_string(),
        });
    }

    let nullifier = normalize_hex32(&nullifier)
        .map_err(|reason| ContractError::InvalidNullifier { reason })?;

    let current_epoch = EPOCH.load(deps.storage)?;
    if epoch != current_epoch {
        return Err(ContractError::WrongEpoch {
            provided: epoch,
            current: current_epoch,
        });
    }

    if let Some(used_epoch) = NULLIFIERS.may_load(deps.storage, &nullifier)? {
        return Err(ContractError::NullifierAlreadyUsed { epoch: used_epoch });
    }
    NULLIFIERS.save(deps.storage, &nullifier, &epoch)?;

    Ok(Response::new()
        .add_attribute("action", "consume_nullifier")
        .add_attribute("nullifier", nullifier)
        .add_attribute("epoch", epoch.to_string()))
}

fn set_gateway(
    deps: DepsMut,
    info: MessageInfo,
    gateway: String,
) -> Result<Response, ContractError> {
    let mut config = CONFIG.load(deps.storage)?;
    if info.sender != config.admin {
        return Err(ContractError::Unauthorized {
            role: "admin".to_string(),
        });
    }
    let gateway = deps.api.addr_validate(&gateway)?;
    config.gateway = Some(gateway.clone());
    CONFIG.save(deps.storage, &config)?;
    Ok(Response::new()
        .add_attribute("action", "set_gateway")
        .add_attribute("gateway", gateway))
}

fn update_config(
    deps: DepsMut,
    info: MessageInfo,
    issuer: Option<String>,
    admin: Option<String>,
) -> Result<Response, ContractError> {
    let mut config = CONFIG.load(deps.storage)?;
    if info.sender != config.admin {
        return Err(ContractError::Unauthorized {
            role: "admin".to_string(),
        });
    }
    let mut response = Response::new().add_attribute("action", "update_config");
    if let Some(issuer) = issuer {
        config.issuer = deps.api.addr_validate(&issuer)?;
        response = response.add_attribute("issuer", config.issuer.clone());
    }
    if let Some(admin) = admin {
        config.admin = deps.api.addr_validate(&admin)?;
        response = response.add_attribute("admin", config.admin.clone());
    }
    CONFIG.save(deps.storage, &config)?;
    Ok(response)
}

// ── Queries ─────────────────────────────────────────────────────────

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::CurrentRoot {} => to_json_binary(&CURRENT_ROOT.load(deps.storage)?),
        QueryMsg::IsValidRoot { root } => to_json_binary(&is_valid_root(deps, &env, &root)?),
        QueryMsg::CurrentEpoch {} => to_json_binary(&EPOCH.load(deps.storage)?),
        QueryMsg::IsNullifierUsed { nullifier } => {
            let normalized = nullifier.to_lowercase();
            to_json_binary(&NULLIFIERS.has(deps.storage, &normalized))
        }
        QueryMsg::Config {} => {
            let config = CONFIG.load(deps.storage)?;
            to_json_binary(&ConfigResponse {
                admin: config.admin.to_string(),
                issuer: config.issuer.to_string(),
                gateway: config.gateway.map(|g| g.to_string()),
                root_grace_period_seconds: config.root_grace_period_seconds,
                current_root: CURRENT_ROOT.load(deps.storage)?,
                current_epoch: EPOCH.load(deps.storage)?,
            })
        }
    }
}

fn is_valid_root(deps: Deps, env: &Env, root: &str) -> StdResult<bool> {
    let normalized = root.to_lowercase();
    if CURRENT_ROOT.load(deps.storage)? == normalized {
        return Ok(true);
    }
    if let Some(previous) = PREVIOUS_ROOT.may_load(deps.storage)? {
        return Ok(previous.root == normalized && env.block.time.seconds() <= previous.valid_until);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normaliza_hex_valido() {
        let upper = format!("0x{}", "AB".repeat(32));
        assert_eq!(normalize_hex32(&upper).unwrap(), format!("0x{}", "ab".repeat(32)));
    }

    #[test]
    fn rechaza_hex_invalido() {
        assert!(normalize_hex32("sin_prefijo").is_err());
        assert!(normalize_hex32("0x1234").is_err()); // corto
        assert!(normalize_hex32(&format!("0x{}", "zz".repeat(32))).is_err()); // no-hex
        assert!(normalize_hex32(&format!("0x{}", "00".repeat(32))).is_err()); // cero
    }
}
