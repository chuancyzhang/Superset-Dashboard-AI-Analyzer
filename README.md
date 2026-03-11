 # Superset Dashboard AI Analyzer
 
 A browser extension that reads Superset dashboard data, sends selected charts to an LLM, and returns an analysis summary.
 
 ## Features
 - Extracts dashboard data from Superset pages
 - Lets you select charts and analyze only what you need
 - Saves analysis history for later review
 - Supports configurable LLM endpoint, key, model, and system prompt
 
 ## Installation
 1. Open Chrome or Edge and go to the extensions page.
 2. Enable Developer Mode.
 3. Click Load unpacked and select this project folder.
 
 ## Usage
 1. Open a Superset dashboard page.
 2. Click the extension icon to open the popup.
 3. Click Extract Page Data to load charts.
 4. Select charts and click Analyze Selected.
 5. View the result and history in the popup.
 
 ## Configuration
 Open the Options page and set:
 - API Base URL
 - API Key
 - Model
 - System Prompt
 
 ## Supported Pages
 The content script matches:
 - https://*/superset/*
 - http://*/superset/*
 - https://*/api/v1/dashboard/*
 - http://*/api/v1/dashboard/*
 - *://*/superset/dashboard/*
 
 ## Project Structure
 - src/background.js: service worker and message routing
 - src/contentScript.js: injects and extracts dashboard data
 - src/inject.js: page-level data access
 - src/popup.html / popup.js / popup.css: UI and interaction
 - src/options.html / options.js / options.css: LLM configuration
 - src/data.html / data.js / data.css: sent data viewer
