'use strict';
// Keep externally managed configuration while selecting one unchanged handler.
require('firebase-functions/v2').setGlobalOptions({ preserveExternalChanges: true });
const handlers = require('./index.js');
module.exports = {
  authorizePosAddOns: handlers.authorizePosAddOns,
  commitPosCheckout: handlers.commitPosCheckout,
  voidPosCheckout: handlers.voidPosCheckout,
  settlePosCheckout: handlers.settlePosCheckout,
  acceptPayAtCounterOrder: handlers.acceptPayAtCounterOrder,
};
