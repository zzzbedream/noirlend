use cosmwasm_std::{Addr, Empty};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};

use noirlend_registry::contract::{execute, instantiate, query};
use noirlend_registry::error::ContractError;
use noirlend_registry::msg::{ConfigResponse, ExecuteMsg, InstantiateMsg, QueryMsg};

const ADMIN: &str = "admin";
const ISSUER: &str = "issuer";
const GATEWAY: &str = "gateway_bridge";
const INTRUSO: &str = "intruso";

fn root(byte: &str) -> String {
    format!("0x{}", byte.repeat(32))
}

fn nullifier(byte: &str) -> String {
    format!("0x{}", byte.repeat(32))
}

fn contract() -> Box<dyn Contract<Empty>> {
    Box::new(ContractWrapper::new(execute, instantiate, query))
}

struct TestEnv {
    app: App,
    registry: Addr,
}

impl TestEnv {
    fn new() -> Self {
        let mut app = App::default();
        let code_id = app.store_code(contract());
        let registry = app
            .instantiate_contract(
                code_id,
                Addr::unchecked(ADMIN),
                &InstantiateMsg {
                    issuer: ISSUER.to_string(),
                    initial_root: root("aa"),
                    initial_epoch: 1,
                    root_grace_period_seconds: Some(3600),
                },
                &[],
                "noirlend-registry",
                None,
            )
            .unwrap();
        // El admin configura el gateway (bridge EVM) tras el deploy.
        app.execute_contract(
            Addr::unchecked(ADMIN),
            registry.clone(),
            &ExecuteMsg::SetGateway {
                gateway: GATEWAY.to_string(),
            },
            &[],
        )
        .unwrap();
        Self { app, registry }
    }

    fn exec(&mut self, sender: &str, msg: &ExecuteMsg) -> Result<(), ContractError> {
        self.app
            .execute_contract(Addr::unchecked(sender), self.registry.clone(), msg, &[])
            .map(|_| ())
            .map_err(|e| e.downcast().unwrap())
    }

    fn query_bool(&self, msg: &QueryMsg) -> bool {
        self.app
            .wrap()
            .query_wasm_smart(self.registry.clone(), msg)
            .unwrap()
    }

    fn query_string(&self, msg: &QueryMsg) -> String {
        self.app
            .wrap()
            .query_wasm_smart(self.registry.clone(), msg)
            .unwrap()
    }

    fn query_u64(&self, msg: &QueryMsg) -> u64 {
        self.app
            .wrap()
            .query_wasm_smart(self.registry.clone(), msg)
            .unwrap()
    }

    fn advance_time(&mut self, seconds: u64) {
        self.app.update_block(|block| {
            block.time = block.time.plus_seconds(seconds);
        });
    }
}

// ── Instanciación ───────────────────────────────────────────────────

#[test]
fn instancia_con_estado_inicial() {
    let env = TestEnv::new();
    assert_eq!(env.query_string(&QueryMsg::CurrentRoot {}), root("aa"));
    assert_eq!(env.query_u64(&QueryMsg::CurrentEpoch {}), 1);
    assert!(env.query_bool(&QueryMsg::IsValidRoot { root: root("aa") }));
    assert!(!env.query_bool(&QueryMsg::IsValidRoot { root: root("bb") }));

    let config: ConfigResponse = env
        .app
        .wrap()
        .query_wasm_smart(env.registry.clone(), &QueryMsg::Config {})
        .unwrap();
    assert_eq!(config.admin, ADMIN);
    assert_eq!(config.issuer, ISSUER);
    assert_eq!(config.gateway, Some(GATEWAY.to_string()));
}

#[test]
fn rechaza_raiz_inicial_invalida() {
    let mut app = App::default();
    let code_id = app.store_code(contract());
    let result = app.instantiate_contract(
        code_id,
        Addr::unchecked(ADMIN),
        &InstantiateMsg {
            issuer: ISSUER.to_string(),
            initial_root: "0x1234".to_string(),
            initial_epoch: 1,
            root_grace_period_seconds: None,
        },
        &[],
        "registro-invalido",
        None,
    );
    assert!(result.is_err());
}

// ── Rotación de raíz ────────────────────────────────────────────────

#[test]
fn solo_el_emisor_rota_la_raiz() {
    let mut env = TestEnv::new();
    let err = env
        .exec(INTRUSO, &ExecuteMsg::UpdateMerkleRoot { new_root: root("bb") })
        .unwrap_err();
    assert!(matches!(err, ContractError::Unauthorized { .. }));

    env.exec(ISSUER, &ExecuteMsg::UpdateMerkleRoot { new_root: root("bb") })
        .unwrap();
    assert_eq!(env.query_string(&QueryMsg::CurrentRoot {}), root("bb"));
}

#[test]
fn normaliza_mayusculas_en_la_raiz() {
    let mut env = TestEnv::new();
    env.exec(
        ISSUER,
        &ExecuteMsg::UpdateMerkleRoot {
            new_root: format!("0x{}", "BB".repeat(32)),
        },
    )
    .unwrap();
    assert_eq!(env.query_string(&QueryMsg::CurrentRoot {}), root("bb"));
}

#[test]
fn ventana_de_gracia_de_la_raiz_anterior() {
    let mut env = TestEnv::new();
    env.exec(ISSUER, &ExecuteMsg::UpdateMerkleRoot { new_root: root("bb") })
        .unwrap();

    // Dentro de la gracia: ambas valen.
    assert!(env.query_bool(&QueryMsg::IsValidRoot { root: root("aa") }));
    assert!(env.query_bool(&QueryMsg::IsValidRoot { root: root("bb") }));

    // Pasada la gracia: solo la nueva.
    env.advance_time(3601);
    assert!(!env.query_bool(&QueryMsg::IsValidRoot { root: root("aa") }));
    assert!(env.query_bool(&QueryMsg::IsValidRoot { root: root("bb") }));
}

// ── Épocas ──────────────────────────────────────────────────────────

#[test]
fn solo_el_emisor_avanza_la_epoca() {
    let mut env = TestEnv::new();
    let err = env.exec(INTRUSO, &ExecuteMsg::AdvanceEpoch {}).unwrap_err();
    assert!(matches!(err, ContractError::Unauthorized { .. }));

    env.exec(ISSUER, &ExecuteMsg::AdvanceEpoch {}).unwrap();
    assert_eq!(env.query_u64(&QueryMsg::CurrentEpoch {}), 2);
}

// ── Nullifiers ──────────────────────────────────────────────────────

#[test]
fn el_gateway_consume_un_nullifier() {
    let mut env = TestEnv::new();
    let n = nullifier("11");
    assert!(!env.query_bool(&QueryMsg::IsNullifierUsed { nullifier: n.clone() }));

    env.exec(
        GATEWAY,
        &ExecuteMsg::ConsumeNullifier {
            nullifier: n.clone(),
            epoch: 1,
        },
    )
    .unwrap();
    assert!(env.query_bool(&QueryMsg::IsNullifierUsed { nullifier: n }));
}

#[test]
fn doble_consumo_rechazado() {
    let mut env = TestEnv::new();
    let n = nullifier("11");
    env.exec(
        GATEWAY,
        &ExecuteMsg::ConsumeNullifier {
            nullifier: n.clone(),
            epoch: 1,
        },
    )
    .unwrap();

    let err = env
        .exec(
            GATEWAY,
            &ExecuteMsg::ConsumeNullifier {
                nullifier: n,
                epoch: 1,
            },
        )
        .unwrap_err();
    assert_eq!(err, ContractError::NullifierAlreadyUsed { epoch: 1 });
}

#[test]
fn epoca_incorrecta_rechazada() {
    let mut env = TestEnv::new();
    let err = env
        .exec(
            GATEWAY,
            &ExecuteMsg::ConsumeNullifier {
                nullifier: nullifier("11"),
                epoch: 5,
            },
        )
        .unwrap_err();
    assert_eq!(
        err,
        ContractError::WrongEpoch {
            provided: 5,
            current: 1
        }
    );
}

#[test]
fn solo_el_gateway_consume() {
    let mut env = TestEnv::new();
    let err = env
        .exec(
            INTRUSO,
            &ExecuteMsg::ConsumeNullifier {
                nullifier: nullifier("11"),
                epoch: 1,
            },
        )
        .unwrap_err();
    assert!(matches!(err, ContractError::Unauthorized { .. }));
}

#[test]
fn consumo_sin_gateway_configurado_falla() {
    let mut app = App::default();
    let code_id = app.store_code(contract());
    let registry = app
        .instantiate_contract(
            code_id,
            Addr::unchecked(ADMIN),
            &InstantiateMsg {
                issuer: ISSUER.to_string(),
                initial_root: root("aa"),
                initial_epoch: 1,
                root_grace_period_seconds: None,
            },
            &[],
            "sin-gateway",
            None,
        )
        .unwrap();

    let err: ContractError = app
        .execute_contract(
            Addr::unchecked(GATEWAY),
            registry,
            &ExecuteMsg::ConsumeNullifier {
                nullifier: nullifier("11"),
                epoch: 1,
            },
            &[],
        )
        .unwrap_err()
        .downcast()
        .unwrap();
    assert_eq!(err, ContractError::GatewayNotSet {});
}

#[test]
fn nullifier_es_case_insensitive() {
    let mut env = TestEnv::new();
    env.exec(
        GATEWAY,
        &ExecuteMsg::ConsumeNullifier {
            nullifier: format!("0x{}", "AB".repeat(32)),
            epoch: 1,
        },
    )
    .unwrap();
    // La consulta en minúsculas lo encuentra (se normalizó al guardar).
    assert!(env.query_bool(&QueryMsg::IsNullifierUsed {
        nullifier: format!("0x{}", "ab".repeat(32)),
    }));
    // Y el reintento en minúsculas es doble-uso.
    let err = env
        .exec(
            GATEWAY,
            &ExecuteMsg::ConsumeNullifier {
                nullifier: format!("0x{}", "ab".repeat(32)),
                epoch: 1,
            },
        )
        .unwrap_err();
    assert_eq!(err, ContractError::NullifierAlreadyUsed { epoch: 1 });
}

// ── Administración ──────────────────────────────────────────────────

#[test]
fn solo_el_admin_cambia_gateway_y_config() {
    let mut env = TestEnv::new();
    let err = env
        .exec(
            INTRUSO,
            &ExecuteMsg::SetGateway {
                gateway: INTRUSO.to_string(),
            },
        )
        .unwrap_err();
    assert!(matches!(err, ContractError::Unauthorized { .. }));

    env.exec(
        ADMIN,
        &ExecuteMsg::UpdateConfig {
            issuer: Some("nuevo_emisor".to_string()),
            admin: None,
        },
    )
    .unwrap();
    let config: ConfigResponse = env
        .app
        .wrap()
        .query_wasm_smart(env.registry.clone(), &QueryMsg::Config {})
        .unwrap();
    assert_eq!(config.issuer, "nuevo_emisor");
}
