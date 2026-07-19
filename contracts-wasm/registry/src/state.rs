use cosmwasm_schema::cw_serde;
use cosmwasm_std::Addr;
use cw_storage_plus::{Item, Map};

#[cw_serde]
pub struct Config {
    /// Admin operacional (multisig): cambia emisor, gateway y a sí mismo.
    pub admin: Addr,
    /// Emisor KYC: única identidad autorizada a rotar la raíz y avanzar épocas.
    pub issuer: Addr,
    /// Dirección (bech32, derivada del WasmRegistryBridge EVM) autorizada a
    /// consumir nullifiers. `None` hasta que el deploy la configure.
    pub gateway: Option<Addr>,
    /// Ventana de gracia (segundos) de la raíz anterior tras una rotación.
    pub root_grace_period_seconds: u64,
}

/// Raíz anterior con su vencimiento, para pruebas en vuelo durante rotaciones.
#[cw_serde]
pub struct PreviousRoot {
    pub root: String,
    /// Timestamp (segundos) hasta el cual sigue siendo válida.
    pub valid_until: u64,
}

pub const CONFIG: Item<Config> = Item::new("config");
/// Raíz vigente en formato "0x" + 64 hex minúsculas — el formato que el
/// WasmRegistryBridge (EVM) parsea sin fricción.
pub const CURRENT_ROOT: Item<String> = Item::new("current_root");
pub const PREVIOUS_ROOT: Item<PreviousRoot> = Item::new("previous_root");
pub const EPOCH: Item<u64> = Item::new("epoch");
/// nullifier ("0x" + 64 hex) → época en la que se consumió.
pub const NULLIFIERS: Map<&str, u64> = Map::new("nullifiers");
