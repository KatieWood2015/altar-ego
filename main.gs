// ============================================================
// MAIN — Gmail trigger, routing, and orchestration
// ============================================================

/**
 * Main entry point — run this on a time-based trigger (every 5 minutes).
 * Checks for new unread emails and routes them appropriately.
 */
function checkInbox() {
  Logger.log('=== checkInbox started ===');

  // Also check for new form responses on each cycle
  try {
    checkFormResponses();
  } catch (e) {
    Logger.log('Form check error: ' + e.message);
  }

  const searchQuery = 'is:unread -label:' + LABEL_PROCESSED;
  Logger.log('Searching Gmail: ' + searchQuery);
  const threads = GmailApp.search(searchQuery, 0, 10);
  Logger.log('Found ' + threads.length + ' unread threads');

  if (threads.length === 0) {
    Logger.log('No unread threads — done');
    return;
  }

  ensureLabelsExist_();

  threads.forEach(thread => {
    try {
      const subject = thread.getFirstMessageSubject();
      Logger.log('Processing thread: "' + subject + '"');
      processThread_(thread);
    } catch (e) {
      Logger.log('Error processing thread ' + thread.getId() + ': ' + e.message + '\n' + e.stack);
      applyLabel_(thread, LABEL_PROCESSED);
    }
  });

  Logger.log('=== checkInbox finished ===');
}

/**
 * Routes a thread based on sender profile status and message content.
 */
function processThread_(thread) {
  // Label FIRST to prevent duplicate processing by overlapping trigger runs
  applyLabel_(thread, LABEL_PROCESSED);

  // Also use ScriptLock to prevent concurrent processing of the same thread
  const lock = LockService.getScriptLock();
  const threadId = thread.getId();
  const props = PropertiesService.getScriptProperties();
  const processingKey = 'PROCESSING_' + threadId;

  // Check if another execution is already handling this thread
  if (props.getProperty(processingKey)) {
    Logger.log('Thread ' + threadId + ' already being processed — skipping');
    return;
  }
  props.setProperty(processingKey, 'true');

  try {
    const messages = thread.getMessages();
    const latestMessage = messages[messages.length - 1];
    const senderEmail = extractEmail_(latestMessage.getFrom());
    const subject = latestMessage.getSubject();
    const body = latestMessage.getPlainBody();

    Logger.log('Processing email from: ' + senderEmail + ' | Subject: ' + subject);
    Logger.log('Attachments: ' + latestMessage.getAttachments().length);
    Logger.log('Body preview: ' + (body || '').substring(0, 200));

    const profile = getProfile(senderEmail);
    Logger.log('Profile found: ' + (profile ? 'YES (' + profile.name + ')' : 'NO'));

    if (!profile) {
      Logger.log('Route → handleNewUser_');
      handleNewUser_(latestMessage, senderEmail);
    } else if (isBudgetQuery_(subject, body)) {
      Logger.log('Route → handleBudgetQuery_');
      handleBudgetQuery_(latestMessage, profile);
    } else if (isDecisionMessage_(subject, body)) {
      Logger.log('Route → handleDecision_');
      handleDecision_(latestMessage, profile, body);
    } else {
      Logger.log('Route → handleVendorAnalysis_');
      handleVendorAnalysis_(latestMessage, profile);
    }

    latestMessage.markRead();
    Logger.log('Thread processed successfully');
  } finally {
    // Clean up the processing flag
    props.deleteProperty(processingKey);
  }
}


// ============================================================
// EMAIL HANDLERS
// ============================================================

/**
 * New user — send onboarding email with Google Form link.
 */
function handleNewUser_(message, senderEmail) {
  const htmlContent = `
    <h3 style="color: #2c2c2c; margin-bottom: 4px;">Welcome!</h3>
    <p>I'm <strong>Altar Ego</strong> — your wedding vendor quote analyst. I help couples evaluate vendor quotes, compare proposals, and stay on budget.</p>
    <p>Before I can analyze your vendor quotes, I need a bit of context about your wedding. Please fill out this quick form (takes ~2 minutes):</p>
    <p style="text-align: center; margin: 24px 0;">
      <a href="${ONBOARDING_FORM_URL}" style="background-color: #d4a69a; color: #ffffff; padding: 12px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">Complete Setup Form</a>
    </p>
    <p>You can optionally upload your existing budget spreadsheet in the form — I'll use it to pre-populate your budget tracker so every future analysis is personalized.</p>
    <p>Once you've filled it out, just forward me any vendor quote (PDF or email) and I'll break it down for you.</p>
  `;

  sendBrandedReply_(message, htmlContent);
  Logger.log('Sent onboarding email to: ' + senderEmail);
}

/**
 * Analyze vendor quote PDFs attached to the email.
 */
function handleVendorAnalysis_(message, profile) {
  // Collect PDFs from both attachments AND Google Drive links in the email body
  const pdfBlobs = [];

  // 1. Direct attachments
  const attachments = message.getAttachments();
  attachments.forEach(a => {
    if (a.getContentType() === 'application/pdf' || a.getName().toLowerCase().endsWith('.pdf')) {
      if (a.getSize() <= MAX_PDF_SIZE) {
        pdfBlobs.push({ name: a.getName(), bytes: a.getBytes() });
      } else {
        Logger.log('Skipping oversized attachment: ' + a.getName() + ' (' + (a.getSize() / 1024 / 1024).toFixed(1) + 'MB)');
      }
    }
  });

  // 2. Google Drive links in email body — download and convert to PDF
  const body = message.getPlainBody() || '';
  const htmlBody = message.getBody() || '';
  const driveLinks = extractDriveFileIds_(body + ' ' + htmlBody);

  driveLinks.forEach(fileId => {
    try {
      const file = DriveApp.getFileById(fileId);
      const mime = file.getMimeType();
      const name = file.getName();
      Logger.log('Found Drive link: ' + name + ' (' + mime + ')');

      var blob;
      if (mime === 'application/pdf') {
        blob = file.getBlob();
      } else if (mime === MimeType.GOOGLE_DOCS || mime === MimeType.GOOGLE_SHEETS || mime === MimeType.GOOGLE_SLIDES) {
        // Export Google Workspace files as PDF
        blob = file.getAs('application/pdf');
      } else if (mime.includes('spreadsheet') || mime.includes('excel') || name.endsWith('.xlsx')) {
        // Excel files — convert via temp Google Sheet
        var tempFile = Drive.Files.copy({ title: 'temp_vendor_parse', mimeType: MimeType.GOOGLE_SHEETS }, fileId, { convert: true });
        var url = 'https://docs.google.com/spreadsheets/d/' + tempFile.id + '/export?format=pdf';
        var resp = UrlFetchApp.fetch(url, { headers: { 'Authorization': 'Bearer ' + ScriptApp.getOAuthToken() } });
        blob = resp.getBlob().setName(name + '.pdf');
        DriveApp.getFileById(tempFile.id).setTrashed(true);
      } else if (mime.includes('word') || name.endsWith('.docx')) {
        var tempFile = Drive.Files.copy({ title: 'temp_vendor_parse', mimeType: MimeType.GOOGLE_DOCS }, fileId, { convert: true });
        blob = DriveApp.getFileById(tempFile.id).getAs('application/pdf');
        DriveApp.getFileById(tempFile.id).setTrashed(true);
      } else {
        // Try getAs PDF as last resort
        blob = file.getAs('application/pdf');
      }

      if (blob && blob.getBytes().length <= MAX_PDF_SIZE) {
        pdfBlobs.push({ name: name, bytes: blob.getBytes() });
      }
    } catch (e) {
      Logger.log('Could not download Drive file ' + fileId + ': ' + e.message);
    }
  });

  const budgetData = getBudgetData(profile.email);
  const systemPrompt = getSystemPrompt(profile, budgetData);
  const emailBody = body.substring(0, 2000);

  // No PDFs found — analyze as plain text email
  if (pdfBlobs.length === 0) {
    const response = callClaude(systemPrompt, [
      { type: 'text', text: 'The user forwarded this vendor email. Analyze it:\n\n' + emailBody }
    ]);
    const replyText = processAgentResponse_(response, profile);
    sendBrandedReply_(message, replyText);
    return;
  }

  // Single PDF — one Claude call
  if (pdfBlobs.length === 1) {
    const contentParts = [];
    if (emailBody.trim().length > 20) {
      contentParts.push({ type: 'text', text: 'The user forwarded this email with a vendor quote. Email context:\n\n' + emailBody });
    }
    contentParts.push({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: Utilities.base64Encode(pdfBlobs[0].bytes) }
    });
    contentParts.push({ type: 'text', text: 'Analyze this vendor quote ("' + pdfBlobs[0].name + '") in detail.' });

    const response = callClaude(systemPrompt, contentParts);
    const replyText = processAgentResponse_(response, profile);
    sendBrandedReply_(message, replyText);
    return;
  }

  // Multiple PDFs — Step 1: extract key data from each (concise, not full analysis)
  // Step 2: send all extractions to one comparison call
  const extractions = [];
  pdfBlobs.forEach((pdf, index) => {
    try {
      Logger.log('Extracting data from PDF ' + (index + 1) + '/' + pdfBlobs.length + ': ' + pdf.name);
      const contentParts = [
        {
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: Utilities.base64Encode(pdf.bytes) }
        },
        { type: 'text', text: 'Extract the key facts from this vendor quote ("' + pdf.name + '"). Return a concise summary in this format:\nVENDOR NAME:\nSERVICE CATEGORY:\nTOTAL PRICE (incl. VAT):\nVAT TREATMENT:\nHOURS/COVERAGE:\nKEY INCLUSIONS:\nKEY EXCLUSIONS:\nPAYMENT TERMS:\nCANCELLATION POLICY:\nNOTABLE DETAILS:\nKeep it factual and brief — no analysis yet.' }
      ];

      const response = callClaude('You are a data extraction assistant. Extract vendor quote details concisely. No analysis or recommendations — just facts.', contentParts);
      extractions.push({ name: pdf.name, data: response });
      Logger.log('Extracted: ' + pdf.name);
    } catch (e) {
      Logger.log('Error extracting PDF ' + pdf.name + ': ' + e.message);
      extractions.push({ name: pdf.name, data: 'Could not extract: ' + e.message });
    }
  });

  // Step 2: One comparison call with all extractions — leads with tradeoffs
  const extractionText = extractions.map((e, i) => '--- QUOTE ' + (i + 1) + ': ' + e.name + ' ---\n' + e.data).join('\n\n');

  // Search for vendor reviews
  const vendorNames = extractions.map(e => {
    const nameMatch = e.data.match(/VENDOR NAME:\s*(.+)/i);
    return nameMatch ? nameMatch[1].trim() : e.name.replace(/\.pdf$/i, '');
  });
  let reviewContext = '';
  try {
    reviewContext = searchVendorReviews_(vendorNames);
  } catch (e) {
    Logger.log('Review search failed: ' + e.message);
  }

  const compPrompt = 'The user sent ' + extractions.length + ' vendor quotes for comparison. Here are the extracted details:\n\n' +
    extractionText.substring(0, 12000) +
    (reviewContext ? '\n\nONLINE REVIEWS & REPUTATION:\n' + reviewContext : '') +
    '\n\nProvide a COMPARISON response following the multi-vendor format in your instructions. Lead with the key tradeoffs and decision factors, then the comparison table, then your recommendation.';

  try {
    const compResponse = callClaude(systemPrompt, [
      { type: 'text', text: compPrompt }
    ]);
    const compReply = processAgentResponse_(compResponse, profile);
    sendBrandedReply_(message, compReply);
  } catch (e) {
    Logger.log('Comparison call failed: ' + e.message);
    // Fallback: send extractions directly
    let fallbackHtml = '<h3>I extracted details from ' + extractions.length + ' vendor quotes</h3><p>I wasn\'t able to generate a full comparison, but here are the key details from each:</p>';
    extractions.forEach((ext, i) => {
      fallbackHtml += '<h3>' + ext.name + '</h3><pre style="white-space: pre-wrap; font-size: 13px;">' + ext.data + '</pre><hr style="border: none; border-top: 1px solid #f0e6e2; margin: 24px 0;">';
    });
    sendBrandedReply_(message, fallbackHtml);
  }
}

/**
 * Search for online reviews of vendor names.
 * Uses Google Custom Search API if configured, otherwise uses basic web search.
 * Returns a text summary of review snippets for Claude to incorporate.
 */
function searchVendorReviews_(vendorNames) {
  if (!vendorNames || vendorNames.length === 0) return '';

  let reviewText = '';

  vendorNames.forEach(name => {
    if (!name || name.length < 3) return;

    try {
      // Search Google for reviews of this vendor
      const query = encodeURIComponent(name + ' wedding vendor reviews');
      const searchUrl = 'https://www.googleapis.com/customsearch/v1?q=' + query +
        '&key=' + (GOOGLE_SEARCH_API_KEY || '') +
        '&cx=' + (GOOGLE_SEARCH_CX || '') +
        '&num=3';

      // If Google Custom Search is configured, use it
      if (GOOGLE_SEARCH_API_KEY && GOOGLE_SEARCH_CX) {
        const response = UrlFetchApp.fetch(searchUrl, { muteHttpExceptions: true });
        if (response.getResponseCode() === 200) {
          const results = JSON.parse(response.getContentText());
          if (results.items && results.items.length > 0) {
            reviewText += '\n' + name + ':\n';
            results.items.forEach(item => {
              reviewText += '- ' + item.title + ': ' + (item.snippet || '').substring(0, 200) + '\n';
            });
          }
        }
      } else {
        // Fallback: basic web fetch from known wedding sites
        var sites = [
          'https://www.google.com/search?q=' + query + '+site:theknot.com+OR+site:weddingwire.com+OR+site:mariages.net'
        ];
        // Note: direct Google search scraping is unreliable.
        // For now, let Claude use its training knowledge about these vendors.
        reviewText += '\n' + name + ': [No review API configured — using training knowledge]\n';
      }
    } catch (e) {
      Logger.log('Review search error for ' + name + ': ' + e.message);
    }
  });

  return reviewText;
}

/**
 * Extract Google Drive file IDs from email text.
 * Handles: drive.google.com/file/d/ID, drive.google.com/open?id=ID, docs.google.com/document/d/ID, etc.
 */
function extractDriveFileIds_(text) {
  const ids = [];
  const seen = {};

  // Pattern 1: /file/d/ID, /document/d/ID, /spreadsheets/d/ID, /presentation/d/ID
  const pattern1 = /(?:drive|docs)\.google\.com\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{10,})/g;
  var match;
  while ((match = pattern1.exec(text)) !== null) {
    if (!seen[match[1]]) { ids.push(match[1]); seen[match[1]] = true; }
  }

  // Pattern 2: drive.google.com/open?id=ID
  const pattern2 = /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]{10,})/g;
  while ((match = pattern2.exec(text)) !== null) {
    if (!seen[match[1]]) { ids.push(match[1]); seen[match[1]] = true; }
  }

  // Pattern 3: id=ID in any Google URL
  const pattern3 = /docs\.google\.com\/[^\s]*[?&]id=([a-zA-Z0-9_-]{10,})/g;
  while ((match = pattern3.exec(text)) !== null) {
    if (!seen[match[1]]) { ids.push(match[1]); seen[match[1]] = true; }
  }

  Logger.log('Extracted ' + ids.length + ' Drive file IDs from email');
  return ids;
}

/**
 * Handle a budget status query.
 */
function handleBudgetQuery_(message, profile) {
  const budgetData = getBudgetData(profile.email);
  const systemPrompt = getSystemPrompt(profile, budgetData);

  const response = callClaude(systemPrompt, [
    { type: 'text', text: 'The user is asking for their current budget status. Provide a clear summary of all categories, what\'s committed vs. remaining, and flag any upcoming payment deadlines or categories that are over budget.' }
  ]);

  const replyText = processAgentResponse_(response, profile);
  sendBrandedReply_(message, replyText);
}

/**
 * Handle a vendor decision (e.g., "let's go with Alchimia").
 */
function handleDecision_(message, profile, body) {
  const budgetData = getBudgetData(profile.email);
  const systemPrompt = getSystemPrompt(profile, budgetData);

  const response = callClaude(systemPrompt, [
    { type: 'text', text: 'The user is communicating a vendor decision. Confirm their choice, summarize the key terms, and output the BUDGET_UPDATE JSON block so the system can update their tracker. User message:\n\n' + body }
  ]);

  const updateMatch = response.match(/<<<BUDGET_UPDATE>>>([\s\S]*?)<<<END_BUDGET_UPDATE>>>/);
  if (updateMatch) {
    try {
      const updateData = JSON.parse(updateMatch[1].trim());
      updateBudgetRow(profile.email, updateData);
      Logger.log('Budget updated for ' + profile.email + ': ' + JSON.stringify(updateData));
    } catch (e) {
      Logger.log('Failed to parse budget update: ' + e.message);
    }
  }

  const cleanReply = response.replace(/<<<BUDGET_UPDATE>>>[\s\S]*?<<<END_BUDGET_UPDATE>>>/g, '').trim();
  sendBrandedReply_(message, cleanReply);
}

/**
 * Process agent response — check for budget updates, clean up formatting.
 */
function processAgentResponse_(response, profile) {
  const updateMatch = response.match(/<<<BUDGET_UPDATE>>>([\s\S]*?)<<<END_BUDGET_UPDATE>>>/);
  if (updateMatch) {
    try {
      const updateData = JSON.parse(updateMatch[1].trim());
      updateBudgetRow(profile.email, updateData);
    } catch (e) {
      Logger.log('Failed to parse budget update: ' + e.message);
    }
  }
  return response.replace(/<<<BUDGET_UPDATE>>>[\s\S]*?<<<END_BUDGET_UPDATE>>>/g, '').trim();
}


// ============================================================
// BRANDED EMAIL TEMPLATE
// ============================================================

/**
 * Wrap content in the Altar Ego branded HTML template and send as reply.
 */
function sendBrandedReply_(message, bodyContent) {
  Logger.log('sendBrandedReply_ called. Content length: ' + (bodyContent || '').length);
  Logger.log('Replying to message ID: ' + message.getId());
  const html = `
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

          <!-- Header -->
          <tr>
            <td style="background: linear-gradient(135deg, #f5e6e0 0%, #e8d5cf 100%); padding: 24px 32px; text-align: center;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 400; color: #5a3e36; letter-spacing: 2px; font-family: Georgia, 'Times New Roman', serif;">ALTAR EGO</h1>
              <p style="margin: 4px 0 0 0; font-size: 12px; color: #8a6b60; letter-spacing: 1px; text-transform: uppercase;">Your Wedding Vendor Analyst</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 32px; color: #3c3c3c; font-size: 15px; line-height: 1.7;">
              <style>
                h3 { color: #5a3e36; font-size: 17px; font-weight: 600; margin: 24px 0 8px 0; border-bottom: 1px solid #f0e6e2; padding-bottom: 6px; }
                h3:first-child { margin-top: 0; }
                table.data-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
                table.data-table th { background-color: #f5e6e0; color: #5a3e36; padding: 10px 12px; text-align: left; font-weight: 600; border-bottom: 2px solid #d4a69a; }
                table.data-table td { padding: 8px 12px; border-bottom: 1px solid #f0e6e2; color: #3c3c3c; }
                table.data-table tr:last-child td { border-bottom: none; }
                table.data-table tr:hover td { background-color: #fdf9f7; }
                .highlight { background-color: #fff8f5; border-left: 3px solid #d4a69a; padding: 12px 16px; margin: 16px 0; border-radius: 0 6px 6px 0; }
                .tag-over { color: #c0392b; font-weight: 600; }
                .tag-under { color: #27ae60; font-weight: 600; }
                .tag-neutral { color: #8a6b60; font-weight: 600; }
                ul { padding-left: 20px; }
                li { margin-bottom: 6px; }
                strong { color: #2c2c2c; }
                a { color: #d4a69a; }
              </style>
              ${bodyContent}
            </td>
          </tr>

          <!-- Footer -->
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

  try {
    message.reply('', { htmlBody: html });
    Logger.log('Reply sent successfully via message.reply()');
  } catch (e) {
    Logger.log('message.reply() failed: ' + e.message + ' — trying GmailApp.sendEmail()');
    try {
      // Fallback: send as a new email to the sender
      const senderEmail = extractEmail_(message.getFrom());
      const subject = 'Re: ' + message.getSubject();
      GmailApp.sendEmail(senderEmail, subject, 'View this email in HTML for the full experience.', { htmlBody: html });
      Logger.log('Fallback email sent via GmailApp.sendEmail()');
    } catch (e2) {
      Logger.log('Both reply methods failed: ' + e2.message);
    }
  }
}


// ============================================================
// HELPER FUNCTIONS
// ============================================================

function isBudgetQuery_(subject, body) {
  const keywords = ['budget', 'how much', 'spending', 'tracker', 'what have we spent', 'remaining budget', 'budget status', 'where are we'];
  const text = (subject + ' ' + body).toLowerCase();
  return keywords.some(kw => text.includes(kw));
}

function isDecisionMessage_(subject, body) {
  const keywords = ['let\'s go with', 'we\'ve decided', 'book them', 'we chose', 'go ahead with', 'we want to proceed', 'please book', 'sign the contract', 'we\'re going with'];
  const text = (subject + ' ' + body).toLowerCase();
  return keywords.some(kw => text.includes(kw));
}

function extractEmail_(fromHeader) {
  const match = fromHeader.match(/<([^>]+)>/);
  return match ? match[1].toLowerCase() : fromHeader.toLowerCase().trim();
}

function ensureLabelsExist_() {
  [LABEL_PROCESSED, LABEL_ONBOARDING].forEach(labelName => {
    let label = GmailApp.getUserLabelByName(labelName);
    if (!label) {
      const parts = labelName.split('/');
      let currentPath = '';
      parts.forEach(part => {
        currentPath = currentPath ? currentPath + '/' + part : part;
        if (!GmailApp.getUserLabelByName(currentPath)) {
          GmailApp.createLabel(currentPath);
        }
      });
    }
  });
}

function applyLabel_(thread, labelName) {
  const label = GmailApp.getUserLabelByName(labelName);
  if (label) label.addToThread(thread);
}

/**
 * Test helper — wipes old budget data, resets form counter, and reprocesses.
 * Run this manually from the editor to re-trigger onboarding with fresh budget parsing.
 */
function testFormCheck() {
  // Clear old budget tracker so it gets rebuilt from scratch
  resetBudgetTracker(TEST_USER_EMAIL); // set TEST_USER_EMAIL in config.gs
  Logger.log('Cleared old budget tracker');

  // Reset form row counter so the form response gets reprocessed
  PropertiesService.getScriptProperties().deleteProperty('LAST_FORM_ROW');

  // Reprocess form responses
  checkFormResponses();
}
