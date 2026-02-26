// rollup.config.js
import resolve from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";
import replace from "@rollup/plugin-replace";
import json from "@rollup/plugin-json";

export default {
  input: "src/index.js",

  output: [
    {
      file: "dist/index.esm.js",
      format: "esm",
      sourcemap: true
    },
    {
      file: "dist/index.cjs.js",
      format: "cjs",
      sourcemap: true,
      exports: "named"
    }
  ],

  plugins: [
    replace({
      preventAssignment: true,
      "process.env.NODE_ENV": JSON.stringify("production")
    }),

    resolve({
      browser: true,
      preferBuiltins: false,
      exportConditions: ["browser", "default"]
    }),

    commonjs({
      transformMixedEsModules: true
    }),

    json()
  ]
};
