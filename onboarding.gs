// ============================================================
// ONBOARDING — Profile creation via form response sheet polling
// ============================================================

/**
 * Check the Google Form responses spreadsheet for new submissions.
 * Called from checkInbox() on the same 5-minute cycle.
 * Tracks the last processed row via ScriptProperties.
 */
function checkFormResponses() {
  if (!FORM_RESPONSES_SPREADSHEET_ID || FORM_RESPONSES_SPREADSHEET_ID === 'YOUR_FORM_RESPONSES_SHEET_ID_HERE') {
    Logger.log('Form responses spreadsheet ID not configured — skipping form check');
    return;
  }

  try {
    const ss = SpreadsheetApp.openById(FORM_RESPONSES_SPREADSHEET_ID);
    const sheet = ss.getSheets()[0]; // Form responses are always on the first sheet
    const data = sheet.getDataRange().getValues();

    if (data.length <= 1) return; // Only headers, no responses

    // Get the last processed row number
    const props = PropertiesService.getScriptProperties();
    const lastProcessed = parseInt(props.getProperty('LAST_FORM_ROW') || '0', 10);

    // Headers are in row 0 — use them to map columns dynamically
    const headers = data[0].map(h => h.toString().toLowerCase());

    // Process any new rows
    for (let i = lastProcessed + 1; i < data.length; i++) {
      const row = data[i];

      // Skip empty rows
      if (!row.some(cell => cell.toString().trim())) continue;

      try {
        const profile = mapFormRowToProfile_(headers, row);

        if (!profile.email) {
          Logger.log('No email in form row ' + (i + 1) + ' — skipping');
          continue;
        }

        // Save profile
        saveProfile(profile);

        // Reset and recreate budget tracker (clears old data if re-running)
        resetBudgetTracker(profile.email);
        createBudgetTracker(profile.email, profile.totalBudget);

        // If they uploaded a budget file, parse it and replace default categories
        if (profile.budgetFileId) {
          parseBudgetUpload_(profile);
        }

        // Send confirmation email
        sendOnboardingConfirmation_(profile);

        Logger.log('Onboarding complete for: ' + profile.email);
      } catch (e) {
        Logger.log('Error processing form row ' + (i + 1) + ': ' + e.message);
      }

      // Update last processed row after each successful row
      props.setProperty('LAST_FORM_ROW', i.toString());
    }
  } catch (e) {
    Logger.log('Error checking form responses: ' + e.message);
  }
}

/**
 * Map a form response row to a profile object using header names.
 */
function mapFormRowToProfile_(headers, row) {
  const profile = {};

  Logger.log('Form headers: ' + JSON.stringify(headers));
  Logger.log('Form row data: ' + JSON.stringify(row.map(c => c.toString().substring(0, 50))));

  for (let j = 0; j < headers.length; j++) {
    const header = headers[j];
    const value = row[j] ? row[j].toString().trim() : '';

    if (!value) continue;

    // Match against actual Google Form question titles:
    // Timestamp | Your email address | Your name | Your partner's name | Venue |
    // Total wedding budget | Preferred Currency | What's most important to you? |
    // Anything else I should know? | Upload your budget spreadsheet.

    if (header.includes('timestamp')) continue;
    else if (header.includes('upload') || header.includes('spreadsheet')) {
      // Google Forms returns a full URL — extract just the file ID
      const idMatch = value.match(/id=([a-zA-Z0-9_-]+)/);
      profile.budgetFileId = idMatch ? idMatch[1] : value;
    }
    else if (header.includes('email')) profile.email = value.toLowerCase().trim();
    else if (header.includes('partner')) {
      // "Your partner's name" — combine with primary name
      if (profile.name) {
        profile.name = profile.name + ' & ' + value;
      } else {
        profile.partnerName = value; // Store temporarily
      }
    }
    else if (header.includes('your name') || (header.includes('name') && !header.includes('partner'))) {
      if (profile.partnerName) {
        profile.name = value + ' & ' + profile.partnerName;
        delete profile.partnerName;
      } else {
        profile.name = value;
      }
    }
    else if (header.includes('venue') || header.includes('location')) profile.location = value;
    else if (header.includes('total') && header.includes('budget')) profile.totalBudget = value;
    else if (header.includes('budget')) profile.totalBudget = value;
    else if (header.includes('currency')) profile.currency = value || 'EUR';
    else if (header.includes('important')) profile.priorities = value;
    else if (header.includes('anything else') || header.includes('should know')) profile.notes = value;

    Logger.log('Mapped header "' + header + '" → value: ' + value.substring(0, 50));
  }

  Logger.log('Final profile: ' + JSON.stringify(profile));
  return profile;
}


// ── BUDGET FILE PARSING ──

/**
 * Parse an uploaded budget spreadsheet using Claude to extract categories and amounts.
 */
function parseBudgetUpload_(profile) {
  try {
    const file = DriveApp.getFileById(profile.budgetFileId);
    const mimeType = file.getMimeType();
    const fileName = file.getName();
    const fileBytes = file.getBlob().getBytes();

    Logger.log('Parsing budget upload: ' + fileName + ' (' + mimeType + ')');

    // Convert to base64
    const fileBase64 = Utilities.base64Encode(fileBytes);

    // For spreadsheets: read as Google Sheet to get clean tabular data (much more reliable than PDF vision)
    if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
      return parseBudgetFromSpreadsheet_(profile, file);
    } else if (mimeType === 'application/pdf' || fileName.endsWith('.pdf')) {
      return parseBudgetFromPdf_(profile, fileBase64);
    } else if (mimeType === 'text/csv' || fileName.endsWith('.csv')) {
      const csvText = file.getBlob().getDataAsString();
      return parseBudgetFromText_(profile, null, csvText);
    }
  } catch (e) {
    Logger.log('Error parsing budget upload: ' + e.message);
  }
}

/**
 * Parse an Excel/Google Sheets budget by reading the data directly.
 * Uses PROGRAMMATIC parsing — no Claude needed. No double counting.
 *
 * Detects this common budget spreadsheet pattern:
 *   [BOLD]  Category Name                          (header row — no numbers)
 *           Line item 1          | 5000  | 5000    (line items)
 *           Line item 2          | 3000  | 3000
 *                                | 8000  | 8000    (subtotal row — empty col A, has numbers)
 *           [empty rows]
 *   [BOLD]  Next Category ...
 *
 * Column B = Estimate (budgeted), Column C = Actual (committed)
 */
function parseBudgetFromSpreadsheet_(profile, file) {
  try {
    // Import Excel into Google Sheets temporarily
    const resource = { title: 'temp_budget_parse', mimeType: MimeType.GOOGLE_SHEETS };
    const tempFile = Drive.Files.copy(resource, file.getId(), { convert: true });
    const tempId = tempFile.id;

    const ss = SpreadsheetApp.openById(tempId);
    const sheet = ss.getSheets()[0]; // Use the first sheet
    const data = sheet.getDataRange().getValues();
    const fonts = sheet.getDataRange().getFontWeights(); // Get bold/normal info

    if (data.length < 2) {
      DriveApp.getFileById(tempId).setTrashed(true);
      Logger.log('Budget spreadsheet has fewer than 2 rows — skipping');
      return;
    }

    // Identify column indices from header row
    // Expected: Column A = item name, B = Estimate, C = Actual, D = Difference, E = Paid, F = Due
    const headers = data[0].map(h => String(h).toLowerCase().trim());
    const estCol = headers.indexOf('estimate') >= 0 ? headers.indexOf('estimate') : 1;
    const actCol = headers.indexOf('actual') >= 0 ? headers.indexOf('actual') : 2;
    const paidCol = headers.indexOf('paid') >= 0 ? headers.indexOf('paid') : 4;
    const dueCol = headers.indexOf('due') >= 0 ? headers.indexOf('due') : 5;

    Logger.log('Columns detected — Estimate: ' + estCol + ', Actual: ' + actCol + ', Paid: ' + paidCol + ', Due: ' + dueCol);

    // Parse categories using the bold-header + subtotal pattern
    const categories = [];
    let currentCategory = null;
    let lineItemCount = 0; // track line items under current category

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const cellA = String(row[0] || '').trim();
      const isBold = fonts[i] && fonts[i][0] === 'bold';
      const colB = parseFloat(String(row[estCol] || '').replace(/[^0-9.\-]/g, '')) || 0;
      const colC = parseFloat(String(row[actCol] || '').replace(/[^0-9.\-]/g, '')) || 0;
      const colPaid = parseFloat(String(row[paidCol] || '').replace(/[^0-9.\-]/g, '')) || 0;
      const colDue = parseFloat(String(row[dueCol] || '').replace(/[^0-9.\-]/g, '')) || 0;

      // Bold row with text in col A and NO numbers = category header
      if (isBold && cellA && !colB && !colC) {
        // If previous category had no subtotal row, push it with 0s
        if (currentCategory) {
          categories.push({ category: currentCategory, estimate: 0, actual: 0, paid: 0, due: 0 });
          Logger.log('Budget category (no subtotal): ' + currentCategory + ' | €0');
        }
        currentCategory = cellA;
        lineItemCount = 0;
        continue;
      }

      // Non-bold row with text in col A and numbers = line item under current category
      if (cellA && (colB || colC) && currentCategory && !isBold) {
        lineItemCount++;
        continue; // Skip individual line items — we only want the subtotal
      }

      // Row with EMPTY col A but HAS numbers = potential subtotal row
      if (!cellA && (colB || colC)) {
        // Grand total detection: compare against running sum of all parsed categories
        const runningEstimate = categories.reduce(function(sum, c) { return sum + c.estimate; }, 0);
        const runningActual = categories.reduce(function(sum, c) { return sum + c.actual; }, 0);

        // It's a grand total if: (a) no current category, OR (b) the value is ≥80% of the running total
        // (which means it's summing everything, not just one category)
        const looksLikeGrandTotal = !currentCategory ||
          (runningEstimate > 0 && colB >= runningEstimate * 0.8) ||
          (runningActual > 0 && colC >= runningActual * 0.8);

        if (looksLikeGrandTotal && categories.length >= 3) {
          Logger.log('Skipping grand total row: Estimate=' + colB + ' Actual=' + colC + ' (running: Est=' + runningEstimate + ' Act=' + runningActual + ')');
          // Push the dangling category (if any) with 0s since this wasn't its subtotal
          if (currentCategory) {
            categories.push({ category: currentCategory, estimate: 0, actual: 0, paid: 0, due: 0 });
            Logger.log('Budget category (no subtotal): ' + currentCategory + ' | €0');
            currentCategory = null;
          }
          continue;
        }

        // Normal subtotal for current category
        if (currentCategory) {
          categories.push({
            category: currentCategory,
            estimate: colB,
            actual: colC,
            paid: colPaid,
            due: colDue
          });
          Logger.log('Budget category: ' + currentCategory + ' | Estimate: €' + colB + ' | Actual: €' + colC + ' | Paid: €' + colPaid + ' | Due: €' + colDue);
          currentCategory = null;
          lineItemCount = 0;
          continue;
        }

        // No current category — skip (orphan total row)
        Logger.log('Skipping orphan total row: Estimate=' + colB + ' Actual=' + colC);
        continue;
      }
    }

    // Handle trailing category with no subtotal (e.g., last category before grand total)
    if (currentCategory) {
      categories.push({ category: currentCategory, estimate: 0, actual: 0, paid: 0, due: 0 });
      Logger.log('Budget category (trailing, no subtotal): ' + currentCategory + ' | €0');
    }

    // Roll up sub-categories that share a common prefix (e.g., "Welcome Event Pizza Party" + "Welcome Event Entertainment" → "Welcome Event")
    var rolled = rollUpSubCategories_(categories);

    Logger.log('Parsed ' + rolled.length + ' budget categories programmatically (after rollup from ' + categories.length + ')');

    // If programmatic parsing found enough categories, use them directly
    if (rolled.length >= 3) {
      const finalCategories = rolled;
      const currency = profile.currency || 'EUR';
      const symbol = currency.toUpperCase() === 'USD' ? '$' : currency.toUpperCase() === 'GBP' ? '£' : '€';

      // Delete the default budget tracker and recreate empty (no default categories)
      // so we ONLY show categories from the uploaded file
      resetBudgetTracker(profile.email);
      const dbSs = getDatabase_();
      const sheetName = 'Budget_' + profile.email.replace(/[^a-zA-Z0-9]/g, '_');
      const budgetSheet = dbSs.insertSheet(sheetName);
      const budgetHeaders = ['Category', 'Budget', 'Vendor Selected', 'Quoted Price', 'Deposit Paid', 'Balance Due', 'Due Date', 'Status', 'Last Updated'];
      budgetSheet.appendRow(budgetHeaders);
      budgetSheet.setFrozenRows(1);
      budgetSheet.getRange(1, 1, 1, budgetHeaders.length).setFontWeight('bold');

      finalCategories.forEach(cat => {
        if (cat.category) {
          const budgetAmt = Math.round(cat.estimate);
          const actualAmt = Math.round(cat.actual);
          const paidAmt = Math.round(cat.paid);
          const dueAmt = Math.round(cat.due);

          updateBudgetRow(profile.email, {
            category: cat.category,
            budget: budgetAmt ? symbol + budgetAmt.toLocaleString('en-US') : '',
            quotedPrice: actualAmt ? symbol + actualAmt.toLocaleString('en-US') : '',
            depositAmount: paidAmt ? symbol + paidAmt.toLocaleString('en-US') : '',
            balanceDue: dueAmt ? symbol + dueAmt.toLocaleString('en-US') : '',
            vendor: '',
            status: actualAmt > 0 ? (paidAmt > 0 ? 'Deposit paid' : 'Quoted') : 'Not started'
          });
        }
      });
      DriveApp.getFileById(tempId).setTrashed(true);
      return;
    }

    // Fallback: programmatic parsing didn't find enough categories
    // This means the spreadsheet uses a different layout — send raw text to Claude
    Logger.log('Programmatic parsing found < 3 categories. Falling back to Claude with raw text.');
    const fallbackSs = SpreadsheetApp.openById(tempId);
    const textData = buildSpreadsheetText_(fallbackSs);
    DriveApp.getFileById(tempId).setTrashed(true);
    return parseBudgetFromText_(profile, null, textData);

  } catch (e) {
    Logger.log('Spreadsheet parsing failed: ' + e.message + '. Falling back to Claude.');
    try {
      const converted = convertExcelToPdfBase64_(file);
      if (converted) {
        return parseBudgetFromPdf_(profile, converted);
      }
    } catch (e2) {
      Logger.log('PDF fallback also failed: ' + e2.message);
    }
  }
}

/**
 * Roll up sub-categories that share a common prefix into a single parent category.
 * E.g., "Welcome Event Pizza Party" + "Welcome Event Entertainment" → "Welcome Event"
 * Only rolls up when 2+ categories share a prefix of ≥2 words.
 */
function rollUpSubCategories_(categories) {
  if (categories.length < 2) return categories;

  // Find groups that share a prefix of at least 2 words
  var groups = {};
  categories.forEach(function(cat, idx) {
    var words = cat.category.split(/\s+/);
    if (words.length < 2) return;
    // Try progressively shorter prefixes (longest first)
    for (var len = words.length - 1; len >= 2; len--) {
      var prefix = words.slice(0, len).join(' ');
      if (!groups[prefix]) groups[prefix] = [];
      groups[prefix].push(idx);
      break; // Use the longest sub-prefix (all but last word)
    }
  });

  // Find prefixes with 2+ matching categories
  var mergedIndices = {};
  var mergedCategories = [];
  Object.keys(groups).forEach(function(prefix) {
    // Count how many categories actually start with this prefix
    var matching = [];
    categories.forEach(function(cat, idx) {
      if (cat.category.indexOf(prefix) === 0 && cat.category !== prefix) {
        matching.push(idx);
      }
    });
    if (matching.length >= 2) {
      // Merge them
      var merged = { category: prefix, estimate: 0, actual: 0, paid: 0, due: 0 };
      matching.forEach(function(idx) {
        merged.estimate += categories[idx].estimate;
        merged.actual += categories[idx].actual;
        merged.paid += categories[idx].paid;
        merged.due += categories[idx].due;
        mergedIndices[idx] = true;
      });
      mergedCategories.push(merged);
      Logger.log('Rolled up ' + matching.length + ' sub-categories into "' + prefix + '" | Estimate: €' + merged.estimate + ' | Actual: €' + merged.actual);
    }
  });

  // Build final list: non-merged originals + merged groups
  var result = [];
  categories.forEach(function(cat, idx) {
    if (!mergedIndices[idx]) result.push(cat);
  });
  result = result.concat(mergedCategories);

  return result;
}

/**
 * Convert a spreadsheet to a clean text representation for Claude fallback.
 */
function buildSpreadsheetText_(ss) {
  let allText = '';
  ss.getSheets().forEach(sheet => {
    const data = sheet.getDataRange().getValues();
    if (data.length === 0) return;
    allText += '=== ' + sheet.getName() + ' ===\n';
    data.forEach((row, i) => {
      if (row.every(cell => !cell && cell !== 0)) return;
      const rowStr = row.map(cell => {
        if (cell === '' || cell === null || cell === undefined) return '';
        return String(cell).substring(0, 50);
      }).join(' | ');
      allText += 'R' + (i + 1) + ' | ' + rowStr + '\n';
    });
  });
  return allText;
}

/**
 * Use Claude to extract budget categories from a PDF.
 */
function parseBudgetFromPdf_(profile, pdfBase64) {
  const prompt = `This is a wedding budget spreadsheet. I need ONE row per major category with the correct total.

CRITICAL — AVOID DOUBLE COUNTING:
This spreadsheet likely has BOTH individual line items AND subtotal/total rows that sum those items. You must use ONE or the other, never both:
- If you see a subtotal or total row for a category (e.g., "Catering Total: €28,400"), USE THAT NUMBER DIRECTLY
- Only sum individual line items yourself if there is NO subtotal row for that group
- Look for rows labeled "total", "subtotal", "totale", or rows that are bold/formatted as summaries
- When in doubt, use the subtotal row — do NOT add subtotals to their own line items

CATEGORIES — map everything into these (10-15 rows max):
  Venue & Accommodation | Catering & Bar | Wedding Planner | Photography | Videography / Cinema | Florals & Decor | Music & Entertainment | Lighting & Audio | Officiant | Hair & Makeup | Attire | Stationery | Transportation | Other

Return ONLY a JSON array, no other text:
[
  {"category": "Venue & Accommodation", "budget": "€35,000"},
  {"category": "Catering & Bar", "budget": "€28,400"}
]`;

  const response = callClaude('You are a data extraction assistant. Your job is to summarize a wedding budget spreadsheet into 10-15 high-level categories with totals. Return ONLY valid JSON, no explanation.', [
    {
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 }
    },
    { type: 'text', text: prompt }
  ]);

  applyBudgetCategories_(profile.email, response);
}

/**
 * Use Claude to extract budget from text content (CSV or extracted text).
 */
function parseBudgetFromText_(profile, file, textContent) {
  if (!textContent && file) {
    try {
      const ss = SpreadsheetApp.open(file);
      const sheet = ss.getSheets()[0];
      const data = sheet.getDataRange().getValues();
      textContent = data.map(row => row.join('\t')).join('\n');
    } catch (e) {
      textContent = file.getBlob().getDataAsString();
    }
  }

  if (!textContent) return;

  const prompt = `This is a wedding budget spreadsheet. I need ONE row per major category with the correct total.

CRITICAL — AVOID DOUBLE COUNTING:
This spreadsheet likely has BOTH individual line items AND subtotal/total rows. You must use ONE or the other, never both:
- If you see a subtotal or total row for a category, USE THAT NUMBER DIRECTLY
- Only sum line items yourself if there is NO subtotal row
- Look for rows labeled "total", "subtotal", "totale", or summary rows
- When in doubt, use the subtotal — do NOT add subtotals to their own line items

CATEGORIES (10-15 rows max): Venue & Accommodation | Catering & Bar | Wedding Planner | Photography | Videography / Cinema | Florals & Decor | Music & Entertainment | Lighting & Audio | Officiant | Hair & Makeup | Attire | Stationery | Transportation | Other

Return ONLY a JSON array, no other text:
[
  {"category": "Venue & Accommodation", "budget": "€35,000"},
  {"category": "Catering & Bar", "budget": "€28,400"}
]

Data:
${textContent.substring(0, 5000)}`;

  const response = callClaude('You are a data extraction assistant. Summarize a wedding budget into 10-15 high-level categories with totals. Return ONLY valid JSON.', [
    { type: 'text', text: prompt }
  ]);

  applyBudgetCategories_(profile.email, response);
}

/**
 * Parse Claude's JSON response and populate the budget tracker.
 */
function applyBudgetCategories_(email, claudeResponse) {
  try {
    let jsonStr = claudeResponse;
    const jsonMatch = claudeResponse.match(/\[[\s\S]*\]/);
    if (jsonMatch) jsonStr = jsonMatch[0];

    const categories = JSON.parse(jsonStr);
    if (!Array.isArray(categories)) return;

    categories.forEach(cat => {
      if (cat.category && cat.budget) {
        updateBudgetRow(email, {
          category: cat.category,
          budget: cat.budget,
          vendor: '',
          quotedPrice: '',
          depositAmount: '',
          balanceDue: '',
          status: 'Not started'
        });
      }
    });

    Logger.log('Pre-populated ' + categories.length + ' budget categories for ' + email);
  } catch (e) {
    Logger.log('Failed to parse budget categories: ' + e.message);
  }
}

/**
 * Convert an Excel file to PDF via temporary Google Sheet for Claude vision.
 */
function convertExcelToPdfBase64_(file) {
  try {
    const resource = { title: 'temp_budget_parse', mimeType: MimeType.GOOGLE_SHEETS };
    const tempFile = Drive.Files.copy(resource, file.getId(), { convert: true });
    const tempId = tempFile.id;

    const url = 'https://docs.google.com/spreadsheets/d/' + tempId + '/export?format=pdf';
    const response = UrlFetchApp.fetch(url, {
      headers: { 'Authorization': 'Bearer ' + ScriptApp.getOAuthToken() }
    });

    DriveApp.getFileById(tempId).setTrashed(true);
    return Utilities.base64Encode(response.getContent());
  } catch (e) {
    Logger.log('Excel to PDF conversion failed: ' + e.message);
    return null;
  }
}

/**
 * Send confirmation email after onboarding is complete.
 */
function sendOnboardingConfirmation_(profile) {
  const budgetData = getBudgetData(profile.email);
  let budgetRows = '';

  const currencySymbol = (profile.currency && profile.currency.toUpperCase() === 'USD') ? '$' :
                         (profile.currency && profile.currency.toUpperCase() === 'GBP') ? '£' : '€';

  if (budgetData && budgetData.length > 0) {
    budgetData.forEach(row => {
      const budgetVal = row.budget ? formatBudgetValue_(row.budget, currencySymbol) : '—';
      budgetRows += `<tr><td>${row.category}</td><td style="text-align: right;">${budgetVal}</td></tr>`;
    });
  }

  const totalFormatted = profile.totalBudget ? formatBudgetValue_(profile.totalBudget, currencySymbol) : 'TBD';

  const budgetSection = budgetRows
    ? `<h3>Budget Tracker</h3>
       <p>I pre-populated your budget from the spreadsheet you uploaded:</p>
       <table class="data-table">
         <thead><tr><th>Category</th><th style="text-align: right;">Allocated</th></tr></thead>
         <tbody>${budgetRows}</tbody>
       </table>
       <p>I'll compare every vendor quote against these category budgets automatically.</p>`
    : '';

  const htmlContent = `
    <h3>You're all set, ${profile.name || 'there'}!</h3>
    <p>Here's what I have on file:</p>
    <table class="data-table">
      <tbody>
        ${profile.weddingDate ? `<tr><td><strong>Wedding Date</strong></td><td>${profile.weddingDate}</td></tr>` : ''}
        <tr><td><strong>Venue</strong></td><td>${profile.location || 'TBD'}</td></tr>
        ${profile.guestCount ? `<tr><td><strong>Guests</strong></td><td>${profile.guestCount}</td></tr>` : ''}
        <tr><td><strong>Total Budget</strong></td><td>${totalFormatted}</td></tr>
        <tr><td><strong>Priorities</strong></td><td>${profile.priorities || 'None specified'}</td></tr>
      </tbody>
    </table>
    ${budgetSection}
    <h3>How to Use Altar Ego</h3>
    <ul>
      <li><strong>Forward a vendor quote</strong> (PDF or email) — I'll extract every line item and compare it to your budget</li>
      <li><strong>Send multiple PDFs</strong> in one email — I'll do a side-by-side comparison</li>
      <li><strong>Reply "let's go with [vendor]"</strong> — I'll lock in the decision and update your tracker</li>
      <li><strong>Email "budget status"</strong> anytime — I'll summarize where things stand</li>
    </ul>
  `;

  // Use the branded template
  const html = wrapInBrandedTemplate_(htmlContent);
  GmailApp.sendEmail(profile.email, 'Your Altar Ego is Ready', 'Your Altar Ego profile is set up. View this email in HTML for the full experience.', {
    htmlBody: html
  });
}

/**
 * Shared branded HTML email template — same as main.gs sendBrandedReply_ but for standalone sends.
 */
function wrapInBrandedTemplate_(bodyContent) {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; background-color: #faf7f5; font-family: Georgia, 'Times New Roman', serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #faf7f5;">
    <tr>
      <td align="center" style="padding: 24px 16px;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.06);">
          <tr>
            <td style="background: linear-gradient(135deg, #f5e6e0 0%, #e8d5cf 100%); padding: 24px 32px; text-align: center;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 400; color: #5a3e36; letter-spacing: 2px; font-family: Georgia, 'Times New Roman', serif;">ALTAR EGO</h1>
              <p style="margin: 4px 0 0 0; font-size: 12px; color: #8a6b60; letter-spacing: 1px; text-transform: uppercase;">Your Wedding Vendor Analyst</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px; color: #3c3c3c; font-size: 15px; line-height: 1.7;">
              <style>
                h3 { color: #5a3e36; font-size: 17px; font-weight: 600; margin: 24px 0 8px 0; border-bottom: 1px solid #f0e6e2; padding-bottom: 6px; }
                h3:first-child { margin-top: 0; }
                table.data-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
                table.data-table th { background-color: #f5e6e0; color: #5a3e36; padding: 10px 12px; text-align: left; font-weight: 600; border-bottom: 2px solid #d4a69a; }
                table.data-table td { padding: 8px 12px; border-bottom: 1px solid #f0e6e2; color: #3c3c3c; }
                table.data-table tr:last-child td { border-bottom: none; }
                .highlight { background-color: #fff8f5; border-left: 3px solid #d4a69a; padding: 12px 16px; margin: 16px 0; border-radius: 0 6px 6px 0; }
                ul { padding-left: 20px; }
                li { margin-bottom: 6px; }
                strong { color: #2c2c2c; }
                a { color: #d4a69a; }
              </style>
              ${bodyContent}
            </td>
          </tr>
          <tr>
            <td style="background-color: #fdf9f7; padding: 20px 32px; border-top: 1px solid #f0e6e2; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #b09a92; font-style: italic;">Altar Ego — helping you make confident vendor decisions</p>
              <p style="margin: 6px 0 0 0; font-size: 11px; color: #ccc;">Reply to this email anytime. I'm here to help.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Format a budget value with currency symbol and thousands separators.
 * Handles values like "145000", "€15,000", "15000.50", etc.
 */
function formatBudgetValue_(value, currencySymbol) {
  if (!value) return '—';
  currencySymbol = currencySymbol || '€';
  const num = parseFloat(String(value).replace(/[^0-9.]/g, ''));
  if (isNaN(num)) return String(value);
  return currencySymbol + Math.round(num).toLocaleString('en-US');
}
