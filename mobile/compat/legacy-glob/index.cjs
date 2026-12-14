// rimraf 2/3 and test-exclude 6 expect the pre-Promise glob callback API.
const { callbackify } = require('node:util');
const api = require('glob');

module.exports = Object.assign(callbackify(api.glob), api);
