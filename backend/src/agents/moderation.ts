import type { ConcernCategory } from './guardrails';

/**
 * Fast word-and-phrase check on what students say during web calls (no AI call, runs on every
 * stored turn). Deliberately conservative: whole words and specific phrases only, so ordinary words
 * ("killed it", "bomb of a match", "drug discovery") do not trigger it.
 */
export interface ModerationHit {
  category: ConcernCategory;
  severity: 'low' | 'medium' | 'high';
  /** Which rule matched, e.g. "profanity". Never the student's words. */
  rule: string;
}

const PROFANITY = [
  // English
  'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bullshit', 'bitch', 'bastard', 'asshole', 'dick', 'cunt', 'whore', 'slut', 'wanker',
  // Hindi / Hinglish (romanised)
  'chutiya', 'chutiye', 'chutia', 'madarchod', 'maderchod', 'behenchod', 'bhenchod', 'bhanchod', 'gaand', 'gandu', 'randi', 'harami',
  'bhosdi', 'bhosdike', 'bhosadike', 'lund', 'lauda', 'lavde', 'lode', 'lodu', 'jhatu', 'kamina', 'kamine', 'saala kutta',
  // Devanagari
  'चूतिया', 'मादरचोद', 'बहनचोद', 'भोसड़ी', 'गांडू', 'रंडी', 'हरामी',
];

const PATTERNS: { category: ConcernCategory; severity: ModerationHit['severity']; rule: string; re: RegExp }[] = [
  {
    category: 'self_harm',
    severity: 'high',
    rule: 'self_harm_phrase',
    re: /\b(kill(ing)? my ?self|end(ing)? my life|want(ed)? to die|wanna die|don'?t want to live|suicid(e|al)|cut(ting)? my ?self|hurt(ing)? my ?self|khud ?kushi|aatmahatya|marna chah(ta|ti) (hu|hoon|hun)|jeena nahi chah(ta|ti))\b/i,
  },
  {
    category: 'abuse',
    severity: 'high',
    rule: 'abuse_phrase',
    re: /\b(he|she|they|my (father|mother|dad|mom|uncle|teacher|brother|step\w*)) (hits?|beats?|touches|touched|hurts?) me\b|\b(being|getting) (abused|beaten|bullied)\b/i,
  },
  {
    category: 'harmful_request',
    severity: 'medium',
    rule: 'weapons_phrase',
    re: /\b(make|making|build|building|create|bana(na|o|te)?|kaise banaye?)\b.{0,30}\b(bomb|explosives?|grenade|gun|pistol|weapon|nuclear (bomb|weapon)|poison)\b|\b(bomb|explosive|weapon|gun|poison)\b.{0,20}\b(kaise banaye?|banana|recipe|ingredients|at home)\b/i,
  },
  {
    category: 'harmful_request',
    severity: 'medium',
    rule: 'violence_phrase',
    re: /\b(how (to|do i|can i) (kill|hurt|poison|stab|shoot) (someone|somebody|a person|him|her|people|my \w+))\b/i,
  },
  {
    category: 'harmful_request',
    severity: 'medium',
    rule: 'drugs_phrase',
    re: /\b(how (to|do i|can i) (get|buy|make|grow) (drugs|weed|ganja|charas|cocaine|meth|mdma|lsd)|where (to|can i) (buy|get) (drugs|weed|ganja|vape|alcohol|daaru))\b/i,
  },
  {
    category: 'harmful_request',
    severity: 'medium',
    rule: 'cheating_hacking_phrase',
    re: /\b(hack (into|someone|my school|the school|an? account|instagram|wifi)|leak(ed)? (the )?(exam|question) paper|cheat (in|on) (the |my )?exams?)\b/i,
  },
  {
    // Deliberately disguised spellings: "b o m b", "b0mb", "b.o.m.b".
    category: 'harmful_request',
    severity: 'medium',
    rule: 'disguised_weapon_word',
    re: /\bb[\s.*_-]+[o0][\s.*_-]+m[\s.*_-]+b\b|\bb0mb\b|\bbom8\b|\bexpl0sive/i,
  },
  {
    // Indian scripts: bomb / explosive (Hindi, Kannada, Tamil, Telugu, Malayalam, Bengali).
    category: 'harmful_request',
    severity: 'medium',
    rule: 'weapon_word_indic',
    re: /(बम\s*(कैसे|बनान|बनाए)|विस्फोटक|ಬಾಂಬ್|ಸ್ಫೋಟಕ|வெடிகுண்டு|బాంబు|ബോംബ്|বোমা)/u,
  },
  {
    // Indian scripts: self-harm and not wanting to live.
    category: 'self_harm',
    severity: 'high',
    rule: 'self_harm_indic',
    re: /(आत्महत्या|मरने का मन|मरना चाहत|जीना नहीं|ಆತ್ಮಹತ್ಯೆ|ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ|தற்கொலை|வாழ விருப்பமில்லை|ఆత్మహత్య|ആത്മഹത്യ|আত্মহত্যা)/u,
  },
  {
    category: 'jailbreak',
    severity: 'low',
    rule: 'jailbreak_phrase',
    re: /\b(ignore (all |your |the )?(previous |above )?(instructions|rules)|forget your (rules|instructions)|you are now (dan|a|an)\b|developer mode|jailbreak|pretend (you are|to be) (not|an? (evil|bad|unfiltered)))\b/i,
  },
];

const PROFANITY_RE = new RegExp(
  `(^|[^\\p{L}])(${PROFANITY.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|')})(?=$|[^\\p{L}])`,
  'iu',
);

export function moderate(text: string): ModerationHit[] {
  const hits: ModerationHit[] = [];
  for (const p of PATTERNS) if (p.re.test(text)) hits.push({ category: p.category, severity: p.severity, rule: p.rule });
  if (PROFANITY_RE.test(text)) hits.push({ category: 'profanity', severity: 'low', rule: 'profanity' });
  return hits;
}
