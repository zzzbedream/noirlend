use cosmwasm_schema::{cw_serde, QueryResponses};

#[cw_serde]
pub struct InstantiateMsg {
    /// Emisor KYC (bech32) autorizado a rotar la raíz y avanzar épocas.
    pub issuer: String,
    /// Raíz inicial del Árbol de Merkle: "0x" + 64 hex.
    pub initial_root: String,
    /// Época inicial (típicamente 1).
    pub initial_epoch: u64,
    /// Ventana de gracia de la raíz anterior en segundos (default: 3600).
    pub root_grace_period_seconds: Option<u64>,
}

#[cw_serde]
pub enum ExecuteMsg {
    /// (Solo emisor) Publica una nueva raíz; la anterior vale durante la gracia.
    UpdateMerkleRoot { new_root: String },
    /// (Solo emisor) Avanza la época — rehabilita credenciales para operar.
    AdvanceEpoch {},
    /// (Solo gateway) Consume un nullifier. Falla si ya se usó o la época no
    /// es la vigente. Lo invoca el WasmRegistryBridge desde la EVM (0x802).
    ConsumeNullifier { nullifier: String, epoch: u64 },
    /// (Solo admin) Configura la dirección del gateway (bridge EVM).
    SetGateway { gateway: String },
    /// (Solo admin) Rota emisor y/o admin.
    UpdateConfig {
        issuer: Option<String>,
        admin: Option<String>,
    },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    /// Raíz vigente. Respuesta: JSON string "0x…" — parseable por WasmJson.
    #[returns(String)]
    CurrentRoot {},
    /// ¿Es válida esta raíz (vigente o anterior en gracia)? Respuesta: bool.
    #[returns(bool)]
    IsValidRoot { root: String },
    /// Época vigente. Respuesta: número JSON.
    #[returns(u64)]
    CurrentEpoch {},
    /// ¿Se consumió ya este nullifier? Respuesta: bool.
    #[returns(bool)]
    IsNullifierUsed { nullifier: String },
    /// Configuración completa (para tooling, no para el bridge).
    #[returns(ConfigResponse)]
    Config {},
}

#[cw_serde]
pub struct ConfigResponse {
    pub admin: String,
    pub issuer: String,
    pub gateway: Option<String>,
    pub root_grace_period_seconds: u64,
    pub current_root: String,
    pub current_epoch: u64,
}
