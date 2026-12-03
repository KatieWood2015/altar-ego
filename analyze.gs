// ============================================================
// ANALYZE — Claude API integration for PDF analysis
// ============================================================

/**
 * Call the Claude API with a system prompt and content parts.
 * Handles PDF documents, text, and images.
 *
 * @param {string} systemPrompt - The system prompt with user context
 * @param {Array} contentParts - Array of content blocks (text, document, image)
 * @returns {string} Claude's response text
 */
function callClaude(systemPrompt, contentParts) {
  const url = 'https://api.anthropic.com/v1/messages';

  const payload = {
    model: CLAUDE_MODEL,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [
      {
        role: 'user',
        content: contentParts
      }
    ]
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': CLAUDE_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  try {
    const response = UrlFetchApp.fetch(url, options);
    const statusCode = response.getResponseCode();
    const responseBody = JSON.parse(response.getContentText());

    if (statusCode !== 200) {
      Logger.log('Claude API error (' + statusCode + '): ' + JSON.stringify(responseBody));
      return 'I encountered an error analyzing this document. Please try forwarding it again. (Error: ' + (responseBody.error?.message || statusCode) + ')';
    }

    // Extract text from response
    const text = responseBody.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n');

    // Log usage for cost tracking
    const usage = responseBody.usage;
    Logger.log('Claude API usage — Input: ' + usage.input_tokens + ' Output: ' + usage.output_tokens +
      ' | Est. cost: $' + ((usage.input_tokens * 3 / 1000000) + (usage.output_tokens * 15 / 1000000)).toFixed(4));

    return text;

  } catch (e) {
    Logger.log('Claude API call failed: ' + e.message);
    return 'I encountered an error connecting to my analysis service. Please try again in a few minutes.\n\n— Altar Ego';
  }
}
