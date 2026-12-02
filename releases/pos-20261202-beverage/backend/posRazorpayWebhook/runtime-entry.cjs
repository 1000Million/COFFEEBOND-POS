'use strict';
// Keep externally managed configuration while selecting one unchanged handler.
require('firebase-functions/v2').setGlobalOptions({ preserveExternalChanges: true });
module.exports = { posRazorpayWebhook: require('./index.js').posRazorpayWebhook };
