# AccessLedger — Login & Excel User Directory

A login-first web portal hosted on GitHub Pages that lets users register, sign in, manage registered user details, and export/import records as a real Excel workbook (`users.xlsx`).

**Live URL:** https://vpandey1989.github.io/user-login-excel-portal/

## Features
- **Login Gate First:** Users must sign in or create an account before accessing the user directory.
- **Excel (`.xlsx`) Export & Import:** Exports a two-sheet workbook (`Users` and `LoginActivity`) using [SheetJS](https://sheetjs.com/), with CSV fallback if offline. Previously exported `.xlsx` files can be imported back to merge or restore users.
- **Hashed Passwords Only:** Passwords are stored as salted SHA-256 hashes (via Web Crypto API) — plaintext passwords are never saved in browser storage or exported to Excel.
- **User Directory Controls:** Search/filter, add users, delete non-active accounts, optional auto-download on new sign-ups, and recent login activity tracking.

## Important Note on Storage
Because GitHub Pages serves static files only, user details are stored in each visitor's browser (`localStorage`) until exported to `users.xlsx`. For a shared, server-side multi-user database or Excel file across devices, pair the frontend with a backend API or hosted database.
