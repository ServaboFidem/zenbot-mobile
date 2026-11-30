// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // React Native text is not HTML: an apostrophe in JSX text is just a character
    rules: { 'react/no-unescaped-entities': 'off' },
  },
]);
