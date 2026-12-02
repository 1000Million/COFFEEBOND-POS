'use strict';
// Keep externally managed configuration while selecting one unchanged handler.
require('firebase-functions/v2').setGlobalOptions({ preserveExternalChanges: true });
module.exports = { createPosRazorpaySession: require('./index.js').createPosRazorpaySession };
