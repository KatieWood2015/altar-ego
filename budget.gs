// ============================================================
// BUDGET — Google Sheet database for profiles + budget tracking
// ============================================================

/**
 * Get or create the master spreadsheet that stores all profiles and budgets.
 */
function getDatabase_() {
  let ss;

  if (SPREADSHEET_ID) {
    ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  } else {
    // Check if we already created one (stored in script properties)
    const props = PropertiesService.getScriptProperties();
    const existingId = props.getProperty('DATABASE_SPREADSHEET_ID');

    if (existingId) {
      try {
        ss = SpreadsheetApp.openById(existingId);
      } catch (e) {
        ss = null;
      }
    }

    if (!ss) {
      ss = SpreadsheetApp.create('Wedding Vendor Agent — Database');
      props.setProperty('DATABASE_SPREADSHEET_ID', ss.getId());
      Logger.log('Created database spreadsheet: ' + ss.getUrl());

      // Set up Profiles sheet
      const profileSheet = ss.getActiveSheet();
      profileSheet.setName('Profiles');
      profileSheet.appendRow([
        'Email', 'Name', 'Wedding Date', 'Location', 'Guest Count',
        'Total Budget', 'Currency', 'Priorities', 'Notes', 'Budget File ID', 'Created'
      ]);
      profileSheet.setFrozenRows(1);
      profileSheet.getRange(1, 1, 1, 11).setFontWeight('bold');
    }
  }

  return ss;
}


// ── PROFILE FUNCTIONS ──

/**
 * Get a user profile by email address.
 * @returns {Object|null} Profile object or null if not found
 */
function getProfile(email) {
  const ss = getDatabase_();
  const sheet = ss.getSheetByName('Profiles');
  if (!sheet) return null;

  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().toLowerCase().trim() === email.toLowerCase().trim()) {
      return {
        email: data[i][0],
        name: data[i][1],
        weddingDate: data[i][2],
        location: data[i][3],
        guestCount: data[i][4],
        totalBudget: data[i][5],
        currency: data[i][6] || 'EUR',
        priorities: data[i][7],
        notes: data[i][8],
        budgetFileId: data[i][9],
        created: data[i][10]
      };
    }
  }
  return null;
}

/**
 * Save or update a user profile.
 */
function saveProfile(profile) {
  const ss = getDatabase_();
  let sheet = ss.getSheetByName('Profiles');

  if (!sheet) {
    sheet = ss.insertSheet('Profiles');
    sheet.appendRow([
      'Email', 'Name', 'Wedding Date', 'Location', 'Guest Count',
      'Total Budget', 'Currency', 'Priorities', 'Notes', 'Budget File ID', 'Created'
    ]);
    sheet.setFrozenRows(1);
  }

  // Check if profile already exists
  const data = sheet.getDataRange().getValues();
  let existingRow = -1;
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().toLowerCase().trim() === profile.email.toLowerCase().trim()) {
      existingRow = i + 1; // 1-indexed
      break;
    }
  }

  const rowData = [
    profile.email,
    profile.name || '',
    profile.weddingDate || '',
    profile.location || '',
    profile.guestCount || '',
    profile.totalBudget || '',
    profile.currency || 'EUR',
    profile.priorities || '',
    profile.notes || '',
    profile.budgetFileId || '',
    existingRow > 0 ? data[existingRow - 1][10] : new Date().toISOString()
  ];

  if (existingRow > 0) {
    sheet.getRange(existingRow, 1, 1, rowData.length).setValues([rowData]);
  } else {
    sheet.appendRow(rowData);
  }
}


// ── BUDGET TRACKER FUNCTIONS ──

/**
 * Delete and recreate the budget tracker tab for a user.
 * Used when re-parsing a budget file to start fresh.
 */
function resetBudgetTracker(email) {
  const ss = getDatabase_();
  const sheetName = 'Budget_' + email.replace(/[^a-zA-Z0-9]/g, '_');
  const sheet = ss.getSheetByName(sheetName);
  if (sheet) {
    ss.deleteSheet(sheet);
    Logger.log('Deleted old budget tracker for: ' + email);
  }
}

/**
 * Create a budget tracker tab for a user.
 */
function createBudgetTracker(email, totalBudget) {
  const ss = getDatabase_();
  const sheetName = 'Budget_' + email.replace(/[^a-zA-Z0-9]/g, '_');

  let sheet = ss.getSheetByName(sheetName);
  if (sheet) return; // Already exists

  sheet = ss.insertSheet(sheetName);

  // Headers
  const headers = ['Category', 'Budget', 'Vendor Selected', 'Quoted Price', 'Deposit Paid', 'Balance Due', 'Due Date', 'Status', 'Last Updated'];
  sheet.appendRow(headers);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');

  // Default wedding categories if no budget file uploaded
  const defaultCategories = [
    'Venue', 'Catering', 'Florals', 'Photography', 'Videography',
    'Bar / Beverage', 'Music / DJ', 'Wedding Planner', 'Attire',
    'Hair & Makeup', 'Stationery', 'Transportation', 'Rentals', 'Other'
  ];

  defaultCategories.forEach(cat => {
    sheet.appendRow([cat, '', '', '', '', '', '', 'Not started', '']);
  });

  // Auto-size columns
  sheet.setColumnWidth(1, 150);
  sheet.setColumnWidth(2, 100);
  sheet.setColumnWidth(3, 150);
  sheet.setColumnWidth(4, 100);
  sheet.setColumnWidth(5, 100);
  sheet.setColumnWidth(6, 100);
  sheet.setColumnWidth(7, 100);
  sheet.setColumnWidth(8, 100);
  sheet.setColumnWidth(9, 150);

  Logger.log('Created budget tracker for: ' + email);
}

/**
 * Get all budget data for a user.
 * @returns {Array} Array of budget row objects
 */
function getBudgetData(email) {
  const ss = getDatabase_();
  const sheetName = 'Budget_' + email.replace(/[^a-zA-Z0-9]/g, '_');
  const sheet = ss.getSheetByName(sheetName);

  if (!sheet) return [];

  const data = sheet.getDataRange().getValues();
  const rows = [];

  for (let i = 1; i < data.length; i++) {
    if (data[i][0]) { // Skip empty rows
      rows.push({
        category: data[i][0],
        budget: data[i][1],
        vendor: data[i][2],
        quotedPrice: data[i][3],
        depositPaid: data[i][4],
        balanceDue: data[i][5],
        dueDate: data[i][6],
        status: data[i][7],
        lastUpdated: data[i][8]
      });
    }
  }

  return rows;
}

/**
 * Fuzzy-match a target category name against existing budget categories.
 * Returns the 1-based row index, or -1 if no match.
 */
function findMatchingCategoryRow_(data, targetCategory) {
  const target = targetCategory.toLowerCase().trim();

  // 1. Exact match
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().toLowerCase().trim() === target) return i + 1;
  }

  // 2. Alias map — common wedding category synonyms
  var ALIASES = {
    'videography': ['cinema', 'video', 'film', 'videographer', 'videography / cinema'],
    'cinema': ['videography', 'video', 'film', 'videographer', 'videography / cinema'],
    'videography / cinema': ['videography', 'cinema', 'video', 'film'],
    'rentals': ['rentals & decor', 'decor', 'decorations', 'rental'],
    'rentals & decor': ['rentals', 'decor', 'decorations', 'rental'],
    'photography': ['photo', 'photographer', 'photos'],
    'catering': ['catering & bar', 'food', 'food & beverage', 'f&b'],
    'catering & bar': ['catering', 'food', 'food & beverage', 'f&b', 'bar'],
    'music / dj': ['music', 'dj', 'entertainment', 'band', 'live entertainment'],
    'live entertainment': ['music', 'music / dj', 'dj', 'entertainment', 'band'],
    'hair & makeup': ['beauty', 'makeup', 'hair', 'hmua'],
    'beauty': ['hair & makeup', 'makeup', 'hair', 'hmua'],
    'florals': ['florals & decor', 'flowers', 'floral'],
    'florals & decor': ['florals', 'flowers', 'floral'],
    'venue': ['venue & accommodation', 'location', 'reception'],
    'venue & accommodation': ['venue', 'location', 'reception'],
    'wedding planner': ['planner', 'coordinator', 'planning'],
    'bar / beverage': ['bar', 'beverage', 'drinks', 'bartender'],
    'attire': ['dress', 'suit', 'clothing', 'wardrobe'],
    'stationery': ['invitations', 'invites', 'paper goods'],
    'transportation': ['transport', 'shuttle', 'car service'],
    'lights & audio': ['lighting & audio', 'lighting', 'audio', 'sound'],
    'lighting & audio': ['lights & audio', 'lighting', 'audio', 'sound'],
    'ceremony/aperitif entertainment': ['ceremony entertainment', 'aperitif', 'ceremony music'],
    'favors & gifts': ['favors', 'gifts', 'bomboniere', 'wedding favors']
  };

  var targetAliases = ALIASES[target] || [];
  for (let i = 1; i < data.length; i++) {
    var existing = data[i][0].toString().toLowerCase().trim();
    if (targetAliases.indexOf(existing) >= 0) return i + 1;
    var existingAliases = ALIASES[existing] || [];
    if (existingAliases.indexOf(target) >= 0) return i + 1;
  }

  // 3. Substring match — one name contains the other
  for (let i = 1; i < data.length; i++) {
    var existing = data[i][0].toString().toLowerCase().trim();
    if (existing.length > 2 && target.length > 2) {
      if (existing.indexOf(target) >= 0 || target.indexOf(existing) >= 0) return i + 1;
    }
  }

  return -1; // No match
}

/**
 * Update a specific row in the budget tracker.
 * Matches on category name with fuzzy/alias matching. Creates the row if no match found.
 */
function updateBudgetRow(email, updateData) {
  const ss = getDatabase_();
  const sheetName = 'Budget_' + email.replace(/[^a-zA-Z0-9]/g, '_');
  let sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    createBudgetTracker(email, '');
    sheet = ss.getSheetByName(sheetName);
  }

  const data = sheet.getDataRange().getValues();
  let targetRow = findMatchingCategoryRow_(data, updateData.category);

  // Build the updated row, preserving existing values for fields not in the update
  const now = new Date().toISOString();

  if (targetRow > 0 && targetRow <= data.length) {
    // Update existing row — only overwrite fields that are provided
    const existing = data[targetRow - 1];
    const newRow = [
      updateData.category || existing[0],
      updateData.budget || existing[1],
      updateData.vendor !== undefined ? updateData.vendor : existing[2],
      updateData.quotedPrice !== undefined ? updateData.quotedPrice : existing[3],
      updateData.depositAmount !== undefined ? updateData.depositAmount : existing[4],
      updateData.balanceDue !== undefined ? updateData.balanceDue : existing[5],
      updateData.depositDueDate || updateData.balanceDueDate || existing[6],
      updateData.status || existing[7],
      now
    ];
    sheet.getRange(targetRow, 1, 1, newRow.length).setValues([newRow]);
  } else {
    // Add new category row
    sheet.appendRow([
      updateData.category,
      updateData.budget || '',
      updateData.vendor || '',
      updateData.quotedPrice || '',
      updateData.depositAmount || '',
      updateData.balanceDue || '',
      updateData.depositDueDate || updateData.balanceDueDate || '',
      updateData.status || 'Not started',
      now
    ]);
  }

  Logger.log('Budget updated — ' + updateData.category + ': ' + (updateData.vendor || 'no vendor') + ' at ' + (updateData.quotedPrice || 'no price'));
}
