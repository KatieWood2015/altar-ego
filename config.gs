// ============================================================
// CONFIG — Wedding Vendor Procurement Agent
// ============================================================

// Replace with your Claude API key
const CLAUDE_API_KEY = 'YOUR_CLAUDE_API_KEY'; // never commit a real key

// Replace with your Google Form URL (created during setup)
const ONBOARDING_FORM_URL = 'YOUR_GOOGLE_FORM_URL';

// Claude model to use
const CLAUDE_MODEL = 'claude-sonnet-4-20250514';

// Spreadsheet ID for the profile + budget database
// This will be auto-created on first run, or you can set it manually
const SPREADSHEET_ID = ''; // Leave empty for auto-creation

// Agent email display name
const AGENT_NAME = 'Altar Ego';

// Google Form responses spreadsheet ID (from the linked responses sheet URL)
// Get this from: https://docs.google.com/spreadsheets/d/THIS_PART/edit
const FORM_RESPONSES_SPREADSHEET_ID = 'YOUR_FORM_RESPONSES_SHEET_ID';

// Maximum PDF size to process (in bytes) — 20MB
const MAX_PDF_SIZE = 20 * 1024 * 1024;

// Labels used to track processed emails
const LABEL_PROCESSED = 'Agent/Processed';
const LABEL_ONBOARDING = 'Agent/Onboarding';

// Google Custom Search API (optional — enables online vendor review lookups)
// Get a free API key at: https://developers.google.com/custom-search/v1/introduction
// Create a search engine at: https://programmablesearchengine.google.com/
const GOOGLE_SEARCH_API_KEY = ''; // Leave empty to skip web reviews
const GOOGLE_SEARCH_CX = '';      // Your Custom Search Engine ID

// Email used by testFormCheck() in main.gs
const TEST_USER_EMAIL = 'you@example.com';
