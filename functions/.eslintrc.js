module.exports = {
  root: true,
  env: {
    node: true,
    commonjs: true,
    es2021: true,
  },
  parserOptions: {
    ecmaVersion: 2021,
  },
  extends: [
    "eslint:recommended",
  ],
  rules: {
    "no-unused-vars": "off",
    "no-undef": "off"
  },
};
