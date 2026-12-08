// Understanding chat messages without AI: buttons and common English / Kannada /
// mixed ("Kanglish") phrases. Pure functions, so they're easy to test.

const INTENTS = [
  'greet', 'menu', 'accept', 'decline', 'cant_come', 'eligibility', 'availability_off', 'availability_on',
  'book_checkup', 'my_status', 'stock', 'need_blood', 'find_bank', 'human', 'medical', 'thanks', 'unknown',
];

const hasKannada = (text) => /[ಀ-೿]/.test(text || '');

// Blood group in free text: "B+", "b positive", "O neg", "ab-ve", "bombay"
function findGroup(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  if (/bombay|\boh\b/.test(t)) return 'Oh';
  const m = t.match(/\b(ab|a|b|o)\s*(\+|\-|−|positive|negative|pos|neg|\+ve|-ve|ve)(?![a-z])/);
  if (!m) return null;
  const sign = /^(\+|positive|pos|\+ve)$/.test(m[2]) ? '+' : /^(-|−|negative|neg|-ve)$/.test(m[2]) ? '-' : null;
  return sign ? `${m[1].toUpperCase()}${sign}` : null;
}

const TALUK_WORDS = {
  Mandya: /mandya|ಮಂಡ್ಯ/i, Maddur: /maddur|ಮದ್ದೂರು/i, Srirangapatna: /srirangapatna|srirangapattana|ಶ್ರೀರಂಗಪಟ್ಟಣ/i,
  Pandavapura: /pandavapura|ಪಾಂಡವಪುರ/i, Nagamangala: /nagamangala|ನಾಗಮಂಗಲ/i, Malavalli: /malavalli|ಮಳವಳ್ಳಿ/i,
  'K.R. Pet': /k\.?\s?r\.?\s?pet|krishnarajpet|ಕೆ\.?ಆರ್\.?\s?ಪೇಟೆ|ಕೃಷ್ಣರಾಜಪೇಟೆ/i,
};
function findTaluk(text) {
  for (const [taluk, re] of Object.entries(TALUK_WORDS)) if (re.test(text || '')) return taluk;
  return null;
}

// Checked in this order: the first match wins.
const RULES = [
  ['medical', /\b(fever|medicine|tablet|antibiotic|pregnan\w*|breastfeed\w*|tattoo|piercing|diabet\w*|sugar|bp|blood pressure|hiv|hepatitis|jaundice|malaria|covid|operation|periods?|menstru\w*|anaemi\w*|haemoglobin|hemoglobin)\b|ಜ್ವರ|ಔಷಧ|ಮಾತ್ರೆ|ಗರ್ಭ|ಸಕ್ಕರೆ|ಕಾಯಿಲೆ/i],
  ['need_blood', /\b(need|needs|want|require|required|urgent(ly)?)\b.{0,20}\bblood\b|\bblood\b.{0,15}\b(needed|urgent)\b|ರಕ್ತ\s*ಬೇಕು|ರಕ್ತ\s*ಅಗತ್ಯ/i],
  ['stock', /\b(stock|in stock|availability|available units?|units? available)\b|ದಾಸ್ತಾನು|ಲಭ್ಯತೆ/i],
  ['book_checkup', /\b(book|booking|check[\s-]?up|appointment|slot|get verified|verify me)\b|ತಪಾಸಣೆ|ಚೆಕ್\s*ಅಪ್|ಬುಕ್/i],
  ['my_status', /\b(my status|am i verified|verification|verified\?)\b|ಸ್ಥಿತಿ|ಪರಿಶೀಲನೆ/i],
  ['eligibility', /\b(when can i (donate|give)|next (donation|eligible)|eligible|eligibility|donate again)\b|ಯಾವಾಗ\s*ದಾನ|ಮತ್ತೆ\s*ದಾನ|ಅರ್ಹ/i],
  ['availability_on', /\b(available again|i'?m back|back home|resume|turn (it )?on|start alerts?)\b|ಮತ್ತೆ\s*ಲಭ್ಯ|ಆನ್\s*ಮಾಡಿ/i],
  ['availability_off', /\b(travel\w*|out of (town|station)|not available|unavailable|unwell|sick|pause|stop alerts?|turn (it )?off|away)\b|ಪ್ರಯಾಣ|ಊರಲ್ಲಿ\s*ಇಲ್ಲ|ಆರೋಗ್ಯ\s*ಸರಿ\s*ಇಲ್ಲ|ಆಫ್\s*ಮಾಡಿ/i],
  ['find_bank', /\b(blood bank|blood centre|blood center|address|location|where is|directions?|phone number)\b|ರಕ್ತ\s*ನಿಧಿ|ವಿಳಾಸ|ಎಲ್ಲಿ/i],
  ['human', /\b(staff|human|person|someone|call me|talk to|speak to|helpline|complain\w*)\b|ಸಿಬ್ಬಂದಿ|ಮಾತನಾಡ/i],
  ['cant_come', /\b(can'?t come|cannot come|won'?t come|not coming|unable to come|cancel)\b|ಬರಲು\s*ಆಗುವುದಿಲ್ಲ|ಬರಲ್ಲ|ಬರಕ್ಕಾಗಲ್ಲ/i],
  ['decline', /^\s*(2|no|nope|nah|not now|not this time|sorry|busy|later|illa)\s*[.!]*\s*$|\b(can'?t|cannot|unable to) (donate|give)\b|ಇಲ್ಲ|ಸಾಧ್ಯವಿಲ್ಲ|ಆಗಲ್ಲ|ಆಗುವುದಿಲ್ಲ/i],
  ['accept', /^\s*(1|yes|yeah|yep|ok|okay|sure|haan|haa|houdu|hu)\s*[.!]*\s*$|\b(i can donate|i will (come|donate)|i'?ll (come|donate)|coming|on my way|count me in|ready to donate)\b|ಹೌದು|ಬರುತ್ತೇನೆ|ದಾನ\s*ಮಾಡುತ್ತೇನೆ|ಸರಿ|ಬರ್ತೀನಿ/i],
  ['thanks', /\b(thank\w*|thx|dhanyavada\w*)\b|ಧನ್ಯವಾದ/i],
  ['greet', /^\s*(hi+|hello|hey|namaskara|namaste|menu|start|help|options?)\b|ನಮಸ್ಕಾರ|ಮೆನು|ಸಹಾಯ/i],
];

/** Rule-based understanding. Returns { intent, group, taluk, confident }. */
function parseText(text) {
  const t = String(text || '').trim();
  const group = findGroup(t);
  const taluk = findTaluk(t);
  if (!t) return { intent: 'unknown', group, taluk, confident: false };
  for (const [intent, re] of RULES) {
    if (re.test(t)) return { intent, group, taluk, confident: true };
  }
  // A blood group with words like "available"/"near" is a stock question
  if (group && /\b(available|near|have|any)\b|ಇದೆಯಾ|ಸಿಗುತ್ತಾ/i.test(t)) return { intent: 'stock', group, taluk, confident: true };
  return { intent: 'unknown', group, taluk, confident: false };
}

/** Button ids look like "accept:<alertId>" or "slot:<bankId>:<isoTime>". */
function parseButton(id) {
  const [action, ...rest] = String(id || '').split(':');
  return { action, args: rest.join(':').split('|') };
}

module.exports = { INTENTS, parseText, parseButton, findGroup, findTaluk, hasKannada };
