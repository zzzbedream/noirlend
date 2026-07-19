//! NoirLend — circuito de membresía KYC.
//!
//! Demuestra, sin revelar `secret_id`, que:
//!   1. `H(secret_id)` es una hoja del Árbol de Merkle cuya raíz publicó el emisor KYC.
//!   2. `nullifier == H(secret_id, epoch)` — un identificador de un solo uso por época,
//!      que el Registry consume para impedir el doble uso de la misma credencial.
//!   3. La prueba queda ligada a `action_binding` (hash del depositante/activo/monto
//!      calculado on-chain), impidiendo replay o front-running de la prueba.
//!
//! El orden de los inputs públicos define el orden del array `publicInputs` que
//! recibe el verificador Solidity: [merkle_root, nullifier, epoch, action_binding].
//! `TREE_DEPTH` en tools/merkle/src/tree.ts DEBE coincidir con `DEPTH`.

use poseidon::Poseidon2;

global DEPTH: u32 = 16;

fn main(
    // ── Privados: jamás salen de la infraestructura de la institución ──
    secret_id: Field,
    merkle_path: [Field; DEPTH],
    path_indices: [Field; DEPTH],
    // ── Públicos ──
    merkle_root: pub Field,
    nullifier: pub Field,
    epoch: pub Field,
    action_binding: pub Field,
) {
    // 1. Membresía: reconstruir la raíz desde la hoja.
    let leaf = Poseidon2::hash([secret_id], 1);
    let mut node = leaf;
    for i in 0..DEPTH {
        let sibling = merkle_path[i];
        let is_right = path_indices[i];
        // Booleanness: cada índice del camino debe ser exactamente 0 o 1.
        assert(is_right * (is_right - 1) == 0, "indice de camino no es bit");
        // is_right == 0 ⇒ (node, sibling) · is_right == 1 ⇒ (sibling, node)
        let left = node + is_right * (sibling - node);
        let right = sibling + is_right * (node - sibling);
        node = Poseidon2::hash([left, right], 2);
    }
    assert(node == merkle_root, "prueba de Merkle invalida");

    // 2. Nullifier correcto para esta época.
    let expected_nullifier = Poseidon2::hash([secret_id, epoch], 2);
    assert(nullifier == expected_nullifier, "nullifier invalido");

    // 3. Binding: el input público forma parte del transcript de la prueba.
    //    La restricción cuadrática lo mantiene presente en el circuito.
    let _ = action_binding * action_binding;
}

// ── Helpers de test ──────────────────────────────────────────────────

/// Raíz de un árbol que contiene únicamente `leaf` en el índice 0
/// (los hermanos son la cadena de zeros: z_0 = 0, z_{i+1} = H(z_i, z_i)).
fn single_leaf_tree(leaf: Field) -> ([Field; DEPTH], Field) {
    let mut zeros = [0; DEPTH];
    let mut z = 0;
    for i in 0..DEPTH {
        zeros[i] = z;
        z = Poseidon2::hash([z, z], 2);
    }
    let mut node = leaf;
    for i in 0..DEPTH {
        node = Poseidon2::hash([node, zeros[i]], 2);
    }
    (zeros, node)
}

#[test]
fn test_membresia_valida() {
    let secret_id = 123;
    let epoch = 7;
    let leaf = Poseidon2::hash([secret_id], 1);
    let (siblings, root) = single_leaf_tree(leaf);
    let nullifier = Poseidon2::hash([secret_id, epoch], 2);
    main(secret_id, siblings, [0; DEPTH], root, nullifier, epoch, 42);
}

#[test(should_fail_with = "prueba de Merkle invalida")]
fn test_raiz_incorrecta() {
    let secret_id = 123;
    let epoch = 7;
    let leaf = Poseidon2::hash([secret_id], 1);
    let (siblings, root) = single_leaf_tree(leaf);
    let nullifier = Poseidon2::hash([secret_id, epoch], 2);
    main(secret_id, siblings, [0; DEPTH], root + 1, nullifier, epoch, 42);
}

#[test(should_fail_with = "nullifier invalido")]
fn test_nullifier_incorrecto() {
    let secret_id = 123;
    let epoch = 7;
    let leaf = Poseidon2::hash([secret_id], 1);
    let (siblings, root) = single_leaf_tree(leaf);
    // nullifier de otra época — debe rechazarse
    let nullifier = Poseidon2::hash([secret_id, epoch + 1], 2);
    main(secret_id, siblings, [0; DEPTH], root, nullifier, epoch, 42);
}

#[test(should_fail_with = "prueba de Merkle invalida")]
fn test_secreto_ajeno() {
    let secret_id = 123;
    let epoch = 7;
    let leaf = Poseidon2::hash([secret_id], 1);
    let (siblings, root) = single_leaf_tree(leaf);
    // otro secreto con una prueba de camino que no le corresponde
    let intruso = 999;
    let nullifier = Poseidon2::hash([intruso, epoch], 2);
    main(intruso, siblings, [0; DEPTH], root, nullifier, epoch, 42);
}
