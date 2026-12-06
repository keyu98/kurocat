#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if !cfg!(any(feature = "facai-only", feature = "tudou-only", feature = "duo", feature = "hachiware-only"))
        && std::env::args().any(|a| a == "--mcp")
    {
        kuro_cat_pet_lib::run_mcp_stdio();
        return;
    }
    kuro_cat_pet_lib::run();
}
