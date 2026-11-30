module.exports = {
  root: true,
  extends: [
    "@pizzaos/eslint-config/next"
  ],
  overrides: [{
    files: ["src/composition/powered-by.tsx"],
    rules: {
      "react/jsx-no-target-blank": ["error", { allowReferrer: true }]
    }
  }],
  ignorePatterns: [
    "next-env.d.ts"
  ]
};
