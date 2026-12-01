'use strict';

// Browser/server shared, deterministic and dependency-free. These are bounded
// disclosure checks, not an attempt to identify every possible encoded secret.
const PRIVACY_NOTICE = 'Please don’t share payment details or verification codes here. Use the secure verification form or Razorpay payment window.';
const PRIVATE_TEXT = '[private content omitted]';
const DIGIT_BASES = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xff10];
function normalized(value) {
  if (typeof value !== 'string' || value.length > 16000) throw new Error('BOND_PRIVACY_INPUT_INVALID');
  return value.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\p{Nd}/gu, digit => {
    const point = digit.codePointAt(0), base = DIGIT_BASES.find(start => point >= start && point <= start + 9);
    return base === undefined ? digit : String(point - base);
  }).replace(/[’‘]/g, "'").replace(/[‐‑‒–—]/g, '-').replace(/\s+/gu, ' ').trim();
}
const SENSITIVE_LABEL = /\b(?:o[\s.-]*t[\s.-]*p|p[\s.-]*i[\s.-]*n|c[\s.-]*v[\s.-]*[vc]|one[ -]*time[ -]*(?:password|code)|pass(?:word|code)|verification[ -]*code|security[ -]*code|api[ _-]*key|access[ _-]*token|refresh[ _-]*token|auth(?:orization)?[ _-]*(?:token|header)|bearer|private[ _-]*key|secret[ _-]*key|upi[ -]*(?:id|address)|vpa)\b|ओटीपी|सीवीवी|पासवर्ड/iu;
const PAYMENT_LABEL = /\b(?:card[ -]*(?:number|no\b|details|expir\w*|valid|security|code)|valid[ -]*(?:thru|through)|expir(?:y|es|ation)(?:[ -]*date)?)\b/iu;
const KNOWN_KEY = /\b(?:AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{12,}|rzp_(?:live|test)_[A-Za-z0-9]+)\b/u;
const CONTACT = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\b/iu;
// Boundaries prevent numeric substrings in validated opaque product/reference IDs.
const LONG_NUMBER = /(?<![\p{L}\p{N}_])\+?\d(?:[ ()-]*\d){9,18}(?![\p{L}\p{N}_])/u;
const BARE_CODE = /^(?:\d[ .-]*){4,8}[.!]?$/u;
function ordinaryOrder(value) {
  return /\b(?:coffee|coffees|latte|lattes|americano|cappuccino|espresso|oat|milk|sugar|ice|menu|basket|cart|budget|price|rupees|standard|regular|recipe|recommend|suggest|add|remove|quantity|cup|cups|drink|drinks|noida|sector)\b|[₹]|कॉफी|चीनी|कप/iu.test(value)
    || /^(?:both|only the (?:first|second) one|that'?s everything|that is everything|yes|no|okay|thanks)[.!]?$/iu.test(value);
}

function protectChatText(value, {pendingSensitive = false} = {}) {
  const text = normalized(value);
  if (text === PRIVACY_NOTICE.replace(/[’‘]/g, "'")) return {text: PRIVACY_NOTICE, blocked: false, pendingSensitive};
  if (text === PRIVATE_TEXT) return {text: PRIVATE_TEXT, blocked: true, pendingSensitive: true};
  // Earlier versions redacted only the first token and could leave a suffix.
  // Treat their markers as a reason to omit the whole restored message.
  const legacyRedaction = /\[private (?:credential|verification code|number|contact|payment address|expiry)\]/iu.test(text);
  const blocked = legacyRedaction || SENSITIVE_LABEL.test(text) || PAYMENT_LABEL.test(text) || KNOWN_KEY.test(text)
    || CONTACT.test(text) || LONG_NUMBER.test(text) || BARE_CODE.test(text)
    || (pendingSensitive && !!text && !ordinaryOrder(text));
  return {text: blocked ? PRIVATE_TEXT : text, blocked, pendingSensitive: blocked};
}

function sanitizeChatHistory(value) {
  if (!Array.isArray(value) || value.length > 100) throw new Error('BOND_PRIVACY_HISTORY_INVALID');
  let pendingSensitive = false;
  const messages = value.map(item => {
    if (!item || typeof item !== 'object' || !['user', 'assistant'].includes(item.role)) throw new Error('BOND_PRIVACY_HISTORY_INVALID');
    const protectedText = protectChatText(item.text, {pendingSensitive});
    // Assistant responses cannot resolve a customer's partially disclosed secret.
    if (item.role === 'user') pendingSensitive = protectedText.pendingSensitive;
    else if (protectedText.blocked) pendingSensitive = true;
    const result = {role: item.role, text: protectedText.text};
    if (typeof item.requestId === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(item.requestId)) result.requestId = item.requestId;
    if (Number.isSafeInteger(item.createdAtMs)) result.createdAtMs = item.createdAtMs;
    return result;
  });
  return {messages, pendingSensitive};
}

module.exports = {PRIVACY_NOTICE, PRIVATE_TEXT, protectChatText, sanitizeChatHistory};
