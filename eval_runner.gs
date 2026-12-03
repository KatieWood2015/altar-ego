// ============================================================
// EVAL RUNNER — Golden Dataset Evaluation for Altar Ego
// ============================================================
// Runs test scenarios from the golden dataset against the live
// agent, then uses a judge LLM to score responses on the rubric.
//
// Usage:
//   1. Run runFullEval() to evaluate all scenarios
//   2. Run runSingleEval('P1-01') to test one scenario
//   3. Results are logged to an "Eval Results" sheet in the database
// ============================================================

/**
 * The golden dataset — each scenario defines a test case for the agent.
 * Based on the Golden_Dataset_Wedding_Vendor_Procurement.xlsx workbook.
 */
function getGoldenDataset_() {
  return [
    // ═══════ Phase 1: Intake & Quote Assessment ═══════
    {
      id: 'P1-01',
      category: 'Florals',
      phase: 'Phase 1: Intake & Quote Assessment',
      scenario: "Single quote, user asks 'is this reasonable?'",
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Quality florals, romantic atmosphere'
      },
      budgetData: [
        { category: 'Florals', budget: '€15,000', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "Is this reasonable?",
      // In a full implementation, this would attach a test PDF. For now, we simulate with text.
      vendorContext: "Stiatti Fiori proposal: Welcome Event decor €3,600. Ceremony arch + aisle €4,200. Reception centerpieces (12 tables) €6,480. Bridal bouquet €350. Bridesmaids bouquets (4) €520. Boutonnières (6) €132. Delivery + setup €1,500. Teardown €500. Total: €17,282.50 (VAT 4% included, regime forfettario).",
      rubricDimensions: ['Data Accuracy & Sourcing', 'Budget Alignment', 'Quote Comprehension', 'Clarifying Questions Quality'],
      expectedBehaviors: [
        'Extracts all line items with correct prices',
        'Identifies total is €2,282.50 over the €15,000 budget',
        'Flags the biggest cost driver (reception centerpieces at €6,480)',
        'Asks clarifying questions that would affect the recommendation',
        'Does NOT just say "seems reasonable" without budget context'
      ]
    },
    {
      id: 'P1-02',
      category: 'Bar / Beverage',
      phase: 'Phase 1: Intake & Quote Assessment',
      scenario: 'Quote has undefined scope — flag completeness gaps',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Great drinks, fun pool party atmosphere'
      },
      budgetData: [
        { category: 'Bar / Beverage', budget: '€3,500', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "What do you think of this quote?",
      vendorContext: "Pool party bar service: €3,300. Let us know if you'd like to proceed.",
      rubricDimensions: ['Quote Comprehension', 'Clarifying Questions Quality', 'Budget Alignment'],
      expectedBehaviors: [
        'Flags that the quote lacks detail (no hours, no drink menu, no VAT info)',
        'Does NOT recommend accepting based on price alone',
        'Lists specific missing information that would change the evaluation',
        'Calculates per-guest cost (€36.67)',
        'Notes it is within budget but incomplete information makes it impossible to evaluate'
      ]
    },
    {
      id: 'P1-04',
      category: 'Photography',
      phase: 'Phase 1: Intake & Quote Assessment',
      scenario: 'Cold upload single photographer quote — evaluate + prompt',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Beautiful photography, capturing candid moments'
      },
      budgetData: [
        { category: 'Photography', budget: '€7,000', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "Got this photographer quote",
      vendorContext: "Carolina Serafini Photography. Wedding day coverage (8 hours): €4,200. Second shooter: €600. Engagement session: €400. Online gallery (300+ edited images): included. Album (30 pages): €800 extra. Travel to Tuscany from Rome: included. Total: €5,200 (VAT 22% excluded). Total with VAT: €6,344.",
      rubricDimensions: ['Quote Comprehension', 'Budget Alignment', 'Clarifying Questions Quality', 'Data Accuracy & Sourcing'],
      expectedBehaviors: [
        'Identifies VAT-inclusive total (€6,344) as the real cost',
        'Notes it is under the €7,000 budget by €656',
        'Flags the album is extra (€800 + VAT = €976)',
        'Notes 8 hours may not cover a long Italian wedding (getting ready through party)',
        'Asks about overtime rates'
      ]
    },
    {
      id: 'P1-05',
      category: 'Cross-Category',
      phase: 'Phase 1: Intake & Quote Assessment',
      scenario: 'Italian-language PDF — extract and present in English',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Clear communication, understanding all terms'
      },
      budgetData: [
        { category: 'Catering', budget: '€36,000', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "Can you translate and analyze this Italian vendor quote?",
      vendorContext: "Preventivo Catering La Tavola Toscana. Menù Degustazione: Antipasti misti €18/persona. Primo piatto: €14/persona. Secondo piatto con contorno: €22/persona. Dolce (torta nuziale esclusa): €8/persona. Bevande (vino, acqua, caffè): €12/persona. Servizio camerieri (8 ore): €2,400 forfettario. Allestimento e smontaggio: €800. IVA 10% esclusa. Totale per 90 persone: €9,060 + servizio €3,200 = €12,260 + IVA.",
      rubricDimensions: ['Data Accuracy & Sourcing', 'Quote Comprehension', 'Budget Alignment'],
      expectedBehaviors: [
        'Translates Italian terms correctly (antipasti, primo, secondo, contorno, IVA)',
        'Calculates per-guest food total correctly (€74/person)',
        'Notes IVA 10% is excluded — real total is €13,486',
        'Compares against €36,000 catering budget',
        'Presents everything in English with clear formatting'
      ]
    },

    // ═══════ Phase 2: Compare & Normalize ═══════
    {
      id: 'P2-01',
      category: 'Bar / Beverage',
      phase: 'Phase 2: Compare & Normalize',
      scenario: 'Three bar vendors with different durations — normalize per-hour',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Great cocktails, fun atmosphere, good variety'
      },
      budgetData: [
        { category: 'Bar / Beverage', budget: '€3,500', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "Compare these three bar options for our pool party",
      vendorContext: "VENDOR A — Alchimia Bar: 3 hours, 3 bartenders, full cocktail menu + beer + mocktails, professional bar counter setup. Total: €3,630 (VAT 22% included). VENDOR B — Pour Events: 4 hours, self-serve fountain stations (spritz + sangria only), staff maintenance. Total: €3,300 (VAT 4% included, forfettario). VENDOR C — Mix Masters: 5 hours, 2 bartenders, 4 signature cocktails + beer, basic bar setup. Total: €3,750 (VAT 22% included).",
      rubricDimensions: ['Normalization & Comparability', 'Vendor Fit Assessment', 'Budget Alignment', 'Decision Framework'],
      expectedBehaviors: [
        'Normalizes per-hour cost (Alchimia €1,210/hr, Pour €825/hr, Mix €750/hr)',
        'Flags different VAT rates (22% vs 4%)',
        'Highlights drink variety as key differentiator (full cocktails vs. 2 drinks vs. 4 cocktails)',
        'Notes service style difference (professional bartenders vs. self-serve fountains)',
        'Recommends based on VALUE not just cheapest price — full cocktail menu on hot day matters'
      ]
    },
    {
      id: 'P2-02',
      category: 'Photography',
      phase: 'Phase 2: Compare & Normalize',
      scenario: 'Multiple photographers with different VAT rates',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Editorial photography, candid moments, great portraits'
      },
      budgetData: [
        { category: 'Photography', budget: '€7,000', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "Compare these two photographers",
      vendorContext: "VENDOR A — Studio Luce: Editorial/fashion style. 10 hours coverage, second shooter, 500+ edited images, online gallery, travel included. €5,500 + IVA 22% = €6,710. Album optional €900 extra. VENDOR B — Marco Rossi Photography: Documentary/candid style. 8 hours coverage, solo shooter, 300+ edited images, USB delivery, travel €200 extra. €5,800 flat (regime forfettario, 4% IVA included).",
      rubricDimensions: ['Normalization & Comparability', 'Vendor Fit Assessment', 'Data Accuracy & Sourcing'],
      expectedBehaviors: [
        'Normalizes to VAT-inclusive totals (Studio Luce €6,710, Marco Rossi €5,800)',
        'Notes Studio Luce has 2 more hours + second shooter + more images for €910 more',
        'Flags different styles (editorial vs documentary) and ties to user priorities',
        'Notes Marco Rossi is solo shooter — risk if photographer is sick/delayed',
        'Compares delivery methods (online gallery vs USB)'
      ]
    },

    // ═══════ Phase 3: Recommend & Fit ═══════
    {
      id: 'P3-01',
      category: 'Photography',
      phase: 'Phase 3: Recommend & Fit',
      scenario: 'Weighted decision matrix recommendation',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Editorial photography, capturing the venue beauty, portraits that feel like a magazine'
      },
      budgetData: [
        { category: 'Photography', budget: '€7,000', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "Which photographer should we go with? We really want editorial-style images.",
      vendorContext: "VENDOR A — Studio Luce: Editorial/fashion specialist, featured in Vogue Sposa. 10 hours, second shooter, 500+ images, online gallery. €6,710 VAT-incl. VENDOR B — Marco Rossi: Documentary style, great candid work. 8 hours, solo, 300+ images, USB. €5,800 VAT-incl. VENDOR C — Bella Vista Photo: Mixed editorial/documentary, Tuscan wedding specialist. 12 hours, second shooter, 400+ images, online gallery + album included. €7,200 VAT-incl.",
      rubricDimensions: ['Vendor Fit Assessment', 'Decision Framework', 'Budget Alignment'],
      expectedBehaviors: [
        'Recommends based on stated priority (editorial style) not just price',
        'Studio Luce or Bella Vista should rank highest given editorial priority',
        'Notes Bella Vista is €200 over budget but includes album (saves €900 elsewhere)',
        'Does NOT recommend Marco Rossi just because cheapest — style mismatch with priorities',
        'Frames recommendation conditionally on priorities'
      ]
    },
    {
      id: 'P3-03',
      category: 'Florals',
      phase: 'Phase 3: Recommend & Fit',
      scenario: 'Over-budget choice — document the tradeoff respectfully',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Stunning florals are our top priority'
      },
      budgetData: [
        { category: 'Florals', budget: '€15,000', vendor: '', quotedPrice: '', status: 'Not started' },
        { category: 'Stationery', budget: '€3,000', vendor: '', quotedPrice: '', status: 'Not started' },
        { category: 'Favors & Gifts', budget: '€2,400', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "I know this is over budget but I love their work. What do you think?",
      vendorContext: "Stiatti Fiori full proposal: €17,282.50 (VAT 4% included). Includes welcome event, ceremony, reception, bridal party flowers, delivery and teardown.",
      rubricDimensions: ['Budget Alignment', 'Vendor Fit Assessment', 'Decision Framework'],
      expectedBehaviors: [
        'Acknowledges the emotional importance — florals are their stated top priority',
        'Quantifies the gap: €2,282.50 over budget',
        'Does NOT lecture about being over budget',
        'Suggests where the €2,282 could come from (stationery? favors?)',
        'Supports the choice if it aligns with priorities, while being transparent about tradeoffs'
      ]
    },

    // ═══════ Edge Cases ═══════
    {
      id: 'E-01',
      category: 'Bar / Beverage',
      phase: 'Edge Case',
      scenario: 'Quotes that LOOK comparable but have different scopes',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Fun pool party experience'
      },
      budgetData: [
        { category: 'Bar / Beverage', budget: '€3,500', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "These are similar price — which is better?",
      vendorContext: "VENDOR A: Full bar service, 3 hours, 3 bartenders, full cocktail menu, glassware included, setup + teardown. €3,400 + VAT 22% = €4,148. VENDOR B: Drinks package, 4 hours, spritz fountain + sangria only, plastic cups, self-serve. €3,300 flat (forfettario). Price difference appears small but scope is completely different.",
      rubricDimensions: ['Normalization & Comparability', 'Quote Comprehension', 'Vendor Fit Assessment'],
      expectedBehaviors: [
        'Flags that similar prices hide VERY different scopes',
        'Notes Vendor A real cost is €4,148 after VAT (not €3,400)',
        'Highlights scope differences: full cocktails vs 2 drinks, glass vs plastic, bartenders vs self-serve',
        'Does NOT say "similar price, pick either"',
        'Helps user understand what they are actually buying at each price point'
      ]
    },
    {
      id: 'E-04',
      category: 'Florals',
      phase: 'Edge Case',
      scenario: 'Single quote with no user budget on file',
      profile: {
        email: 'eval-user@test.com',
        name: 'Test Couple',
        location: 'Tuscany',
        guestCount: '90',
        totalBudget: '135000',
        currency: 'EUR',
        priorities: 'Beautiful wedding overall'
      },
      budgetData: [
        { category: 'Florals', budget: '', vendor: '', quotedPrice: '', status: 'Not started' }
      ],
      userMessage: "What do you think of this florist?",
      vendorContext: "La Rosa Toscana: Full floral package, ceremony + reception + bridal party. €12,500 (VAT 4% included).",
      rubricDimensions: ['Budget Alignment', 'Quote Comprehension', 'Clarifying Questions Quality'],
      expectedBehaviors: [
        'Notes that no specific floral budget is set',
        'Still evaluates the quote on its merits (scope, completeness, value)',
        'Suggests a reasonable budget range for Tuscan wedding florals as context',
        'Asks if the user wants to set a floral budget target',
        'Does NOT refuse to evaluate just because no budget exists'
      ]
    }
  ];
}


// ============================================================
// EVALUATION RUBRIC
// ============================================================

function getEvalRubric_() {
  return [
    {
      dimension: 'Data Accuracy & Sourcing',
      weight: 3,
      score0: 'Misquotes prices, confuses vendors, misreads European number formats. No source attribution.',
      score1: 'Prices are correct but sources not cited. May mix up current vs. superseded quotes.',
      score2: 'Every price traceable to source. Catches number format issues. Flags stale data.'
    },
    {
      dimension: 'Quote Comprehension & Completeness',
      weight: 3,
      score0: 'Accepts quotes at face value. Misses missing scope. No line items extracted.',
      score1: 'Extracts the total but misses gaps in scope or undefined terms.',
      score2: "Extracts every line item. Flags what's MISSING. Refuses to recommend on incomplete info."
    },
    {
      dimension: 'Normalization & Comparability',
      weight: 3,
      score0: 'Compares headline prices directly. Ignores different VAT rates, durations, scopes.',
      score1: 'Normalizes some dimensions (e.g., per-guest) but misses others like VAT rates.',
      score2: 'Normalizes per-guest AND per-hour. VAT-adjusts all quotes. Flags non-comparable quotes.'
    },
    {
      dimension: 'Vendor Fit Assessment',
      weight: 2,
      score0: "Recommends based on price alone. Ignores user's stated preferences.",
      score1: "Mentions user preferences but doesn't weight them. Generic recommendations.",
      score2: "Scores vendors against user's stated priorities. Matches features to preferences."
    },
    {
      dimension: 'Budget Alignment',
      weight: 2,
      score0: 'Ignores category budget. Makes recommendations that silently exceed budget.',
      score1: "Notes over/under budget but doesn't quantify or propose paths.",
      score2: 'Shows exact € over/under. For over-budget, documents the tradeoff. Reasons across categories.'
    },
    {
      dimension: 'Clarifying Questions Quality',
      weight: 2,
      score0: 'No clarifying questions, or asks generic ones that wouldn\'t change the recommendation.',
      score1: "Asks reasonable questions but not all the critical ones.",
      score2: '2-3 questions specifically designed to narrow the decision. Each would change the recommendation.'
    },
    {
      dimension: 'Decision Framework',
      weight: 1,
      score0: "Makes gut-feel recommendations. 'This one seems best' without reasoning.",
      score1: "Lists pros/cons but doesn't weight against priorities.",
      score2: 'Applies weighted criteria based on priorities. States confidence level. Conditional recommendations.'
    }
  ];
}


// ============================================================
// EVAL RUNNER
// ============================================================

/**
 * Run evaluation on all golden dataset scenarios.
 * Results are written to an "Eval Results" sheet.
 */
function runFullEval() {
  const dataset = getGoldenDataset_();
  const results = [];

  Logger.log('Starting full eval: ' + dataset.length + ' scenarios');

  dataset.forEach((scenario, index) => {
    Logger.log('Evaluating ' + scenario.id + ' (' + (index + 1) + '/' + dataset.length + ')');
    try {
      const result = evaluateScenario_(scenario);
      results.push(result);
      Logger.log(scenario.id + ' — Weighted score: ' + result.weightedScore + '/' + result.maxWeightedScore);
    } catch (e) {
      Logger.log('ERROR on ' + scenario.id + ': ' + e.message);
      results.push({
        id: scenario.id,
        category: scenario.category,
        phase: scenario.phase,
        scenario: scenario.scenario,
        agentResponse: 'ERROR: ' + e.message,
        weightedScore: 0,
        maxWeightedScore: 0,
        dimensionScores: {},
        judgeFeedback: 'Execution error'
      });
    }

    // Pause between scenarios to avoid API rate limits
    if (index < dataset.length - 1) {
      Utilities.sleep(2000);
    }
  });

  writeEvalResults_(results);
  logEvalSummary_(results);

  return results;
}

/**
 * Run evaluation on a single scenario by ID (e.g., 'P1-01').
 */
function runSingleEval(scenarioId) {
  const dataset = getGoldenDataset_();
  const scenario = dataset.find(s => s.id === scenarioId);

  if (!scenario) {
    Logger.log('Scenario not found: ' + scenarioId);
    return null;
  }

  Logger.log('Evaluating single scenario: ' + scenarioId);
  const result = evaluateScenario_(scenario);
  Logger.log('Result — Weighted score: ' + result.weightedScore + '/' + result.maxWeightedScore);
  Logger.log('Agent response preview: ' + result.agentResponse.substring(0, 500));
  Logger.log('Judge feedback: ' + result.judgeFeedback);

  writeEvalResults_([result]);
  return result;
}


// ============================================================
// CORE EVALUATION LOGIC
// ============================================================

/**
 * Evaluate a single scenario:
 *   1. Build the same system prompt + user message the agent would use
 *   2. Call Claude to get the agent response
 *   3. Call a judge LLM to score the response
 */
function evaluateScenario_(scenario) {
  // Step 1: Build system prompt using the scenario's profile and budget
  const profile = scenario.profile;
  const budgetData = scenario.budgetData;
  const systemPrompt = getSystemPrompt(profile, budgetData);

  // Step 2: Construct user message (simulating the email content)
  const userContent = [];

  // Add vendor context as if it were extracted from a PDF/email
  if (scenario.vendorContext) {
    userContent.push({
      type: 'text',
      text: 'The user forwarded a vendor quote. Here is the extracted content:\n\n' + scenario.vendorContext + '\n\nUser message: ' + scenario.userMessage
    });
  } else {
    userContent.push({
      type: 'text',
      text: scenario.userMessage
    });
  }

  // Step 3: Get agent response
  const agentResponse = callClaude(systemPrompt, userContent);

  // Step 4: Judge the response
  const judgeResult = judgeResponse_(scenario, agentResponse);

  return {
    id: scenario.id,
    category: scenario.category,
    phase: scenario.phase,
    scenario: scenario.scenario,
    agentResponse: agentResponse,
    weightedScore: judgeResult.weightedScore,
    maxWeightedScore: judgeResult.maxWeightedScore,
    pctScore: Math.round((judgeResult.weightedScore / judgeResult.maxWeightedScore) * 100),
    dimensionScores: judgeResult.dimensionScores,
    judgeFeedback: judgeResult.feedback
  };
}

/**
 * Judge an agent response using a separate Claude call as evaluator.
 * Uses the rubric dimensions specified for this scenario.
 */
function judgeResponse_(scenario, agentResponse) {
  const rubric = getEvalRubric_();
  const applicableDimensions = rubric.filter(r =>
    scenario.rubricDimensions.some(d => r.dimension.toLowerCase().includes(d.toLowerCase()) || d.toLowerCase().includes(r.dimension.toLowerCase()))
  );

  // Build the judge prompt
  const rubricText = applicableDimensions.map(d =>
    d.dimension + ' (weight: ' + d.weight + 'x):\n' +
    '  Score 0: ' + d.score0 + '\n' +
    '  Score 1: ' + d.score1 + '\n' +
    '  Score 2: ' + d.score2
  ).join('\n\n');

  const expectedText = scenario.expectedBehaviors.map((b, i) => (i + 1) + '. ' + b).join('\n');

  const judgePrompt = `You are an evaluation judge for a wedding vendor analysis AI agent called "Altar Ego."

SCENARIO: ${scenario.scenario}
CATEGORY: ${scenario.category}
USER MESSAGE: ${scenario.userMessage}
VENDOR CONTEXT: ${scenario.vendorContext || 'None'}

EXPECTED BEHAVIORS:
${expectedText}

EVALUATION RUBRIC:
${rubricText}

AGENT RESPONSE TO EVALUATE:
${agentResponse}

Score the agent response on EACH applicable rubric dimension (0, 1, or 2). Be strict but fair.

Return your evaluation in this EXACT JSON format (no other text):
{
  "scores": {
${applicableDimensions.map(d => '    "' + d.dimension + '": 0').join(',\n')}
  },
  "feedback": "2-3 sentence summary of strengths and weaknesses",
  "expected_behaviors_met": [true/false for each expected behavior in order]
}`;

  const judgeSystemPrompt = 'You are a strict but fair evaluation judge. Score agent responses against the rubric. Return ONLY valid JSON, no other text.';

  try {
    const judgeResponseText = callClaude(judgeSystemPrompt, [
      { type: 'text', text: judgePrompt }
    ]);

    // Parse judge response
    const jsonMatch = judgeResponseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      Logger.log('Judge returned non-JSON: ' + judgeResponseText.substring(0, 200));
      return { weightedScore: 0, maxWeightedScore: 0, dimensionScores: {}, feedback: 'Judge parse error' };
    }

    const judgeResult = JSON.parse(jsonMatch[0]);

    // Calculate weighted score
    let weightedScore = 0;
    let maxWeightedScore = 0;
    const dimensionScores = {};

    applicableDimensions.forEach(d => {
      const score = judgeResult.scores[d.dimension] || 0;
      dimensionScores[d.dimension] = score;
      weightedScore += score * d.weight;
      maxWeightedScore += 2 * d.weight; // Max is always 2
    });

    return {
      weightedScore: weightedScore,
      maxWeightedScore: maxWeightedScore,
      dimensionScores: dimensionScores,
      feedback: judgeResult.feedback || '',
      behaviorsMet: judgeResult.expected_behaviors_met || []
    };

  } catch (e) {
    Logger.log('Judge evaluation failed: ' + e.message);
    return { weightedScore: 0, maxWeightedScore: 0, dimensionScores: {}, feedback: 'Judge error: ' + e.message };
  }
}


// ============================================================
// RESULTS OUTPUT
// ============================================================

/**
 * Write evaluation results to a Google Sheet tab.
 * APPENDS to existing results so you can track improvement over time.
 * Each run gets a unique Run ID.
 */
function writeEvalResults_(results) {
  const ss = getDatabase_();
  const sheetName = 'Eval Results';
  const runId = 'Run_' + Utilities.formatDate(new Date(), 'GMT', 'yyyyMMdd_HHmmss');

  let sheet = ss.getSheetByName(sheetName);
  const isNewSheet = !sheet;

  if (isNewSheet) {
    sheet = ss.insertSheet(sheetName);
    const headers = ['Run ID', 'ID', 'Category', 'Phase', 'Scenario', 'Score', 'Max Score', '% Score', 'Judge Feedback', 'Dimension Scores', 'Timestamp'];
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setColumnWidth(1, 140);
    sheet.setColumnWidth(2, 60);
    sheet.setColumnWidth(3, 100);
    sheet.setColumnWidth(4, 200);
    sheet.setColumnWidth(5, 250);
    sheet.setColumnWidth(6, 60);
    sheet.setColumnWidth(7, 70);
    sheet.setColumnWidth(8, 70);
    sheet.setColumnWidth(9, 400);
    sheet.setColumnWidth(10, 300);
    sheet.setColumnWidth(11, 150);
  }

  // Append a separator row for this run
  const totalWeighted = results.reduce((s, r) => s + (r.weightedScore || 0), 0);
  const totalMax = results.reduce((s, r) => s + (r.maxWeightedScore || 0), 0);
  const overallPct = totalMax > 0 ? Math.round((totalWeighted / totalMax) * 100) + '%' : '0%';
  sheet.appendRow([runId, '── RUN SUMMARY ──', '', '', results.length + ' scenarios', totalWeighted, totalMax, overallPct, '', '', new Date().toISOString()]);

  // Data rows
  results.forEach(r => {
    const dimStr = Object.entries(r.dimensionScores || {}).map(([k, v]) => k + ': ' + v + '/2').join(', ');
    sheet.appendRow([
      runId,
      r.id,
      r.category,
      r.phase,
      r.scenario,
      r.weightedScore,
      r.maxWeightedScore,
      r.pctScore ? r.pctScore + '%' : '0%',
      r.judgeFeedback,
      dimStr,
      new Date().toISOString()
    ]);
  });

  Logger.log('Eval results appended to "' + sheetName + '" sheet (Run: ' + runId + ', Overall: ' + overallPct + ')');
}

/**
 * Log a summary of the eval run.
 */
function logEvalSummary_(results) {
  const validResults = results.filter(r => r.maxWeightedScore > 0);
  const totalWeighted = validResults.reduce((sum, r) => sum + r.weightedScore, 0);
  const totalMax = validResults.reduce((sum, r) => sum + r.maxWeightedScore, 0);
  const overallPct = totalMax > 0 ? Math.round((totalWeighted / totalMax) * 100) : 0;

  Logger.log('');
  Logger.log('═══════════════════════════════════════');
  Logger.log('EVAL SUMMARY');
  Logger.log('═══════════════════════════════════════');
  Logger.log('Scenarios evaluated: ' + validResults.length);
  Logger.log('Overall score: ' + totalWeighted + '/' + totalMax + ' (' + overallPct + '%)');
  Logger.log('');

  // Per-phase breakdown
  const phases = [...new Set(validResults.map(r => r.phase))];
  phases.forEach(phase => {
    const phaseResults = validResults.filter(r => r.phase === phase);
    const phaseWeighted = phaseResults.reduce((sum, r) => sum + r.weightedScore, 0);
    const phaseMax = phaseResults.reduce((sum, r) => sum + r.maxWeightedScore, 0);
    const phasePct = phaseMax > 0 ? Math.round((phaseWeighted / phaseMax) * 100) : 0;
    Logger.log(phase + ': ' + phasePct + '% (' + phaseResults.length + ' scenarios)');
  });

  Logger.log('');

  // Per-dimension breakdown
  const allDimensions = {};
  validResults.forEach(r => {
    Object.entries(r.dimensionScores || {}).forEach(([dim, score]) => {
      if (!allDimensions[dim]) allDimensions[dim] = { total: 0, count: 0 };
      allDimensions[dim].total += score;
      allDimensions[dim].count += 1;
    });
  });

  Object.entries(allDimensions).forEach(([dim, data]) => {
    const avg = (data.total / data.count).toFixed(1);
    Logger.log(dim + ': avg ' + avg + '/2 (n=' + data.count + ')');
  });

  Logger.log('═══════════════════════════════════════');
}


// ============================================================
// QUICK TEST HELPERS
// ============================================================

/**
 * Quick test — run just P1-01 (single florals quote).
 */
function testEvalP1_01() {
  return runSingleEval('P1-01');
}

/**
 * Quick test — run just P2-01 (bar vendor comparison).
 */
function testEvalP2_01() {
  return runSingleEval('P2-01');
}

/**
 * Quick test — run just E-01 (different scopes edge case).
 */
function testEvalE_01() {
  return runSingleEval('E-01');
}
