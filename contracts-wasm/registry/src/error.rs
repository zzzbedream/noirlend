use cosmwasm_std::StdError;
use thiserror::Error;

#[derive(Error, Debug, PartialEq)]
pub enum ContractError {
    #[error(transparent)]
    Std(#[from] StdError),

    #[error("no autorizado: se requiere {role}")]
    Unauthorized { role: String },

    #[error("raiz invalida: {reason}")]
    InvalidRoot { reason: String },

    #[error("nullifier invalido: {reason}")]
    InvalidNullifier { reason: String },

    #[error("epoca incorrecta: se envio {provided}, la vigente es {current}")]
    WrongEpoch { provided: u64, current: u64 },

    #[error("nullifier ya consumido en la epoca {epoch}")]
    NullifierAlreadyUsed { epoch: u64 },

    #[error("el gateway aun no fue configurado")]
    GatewayNotSet {},
}
