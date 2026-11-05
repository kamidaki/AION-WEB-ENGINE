fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        let mut res = winres::WindowsResource::new();
        res.set_icon("app_icon.ico");
        res.set("CompanyName", "Lost Academy Group");
        res.set("FileDescription", "Aion Web Port Server & Admin Dashboard");
        res.set("ProductName", "Aion Classic 5.0");
        res.set("LegalCopyright", "Copyright (C) 2026 Lost Academy Group");
        res.set("ProductVersion", "5.0.0.0");
        res.set("FileVersion", "5.0.0.0");
        let _ = res.compile();
    }
}
