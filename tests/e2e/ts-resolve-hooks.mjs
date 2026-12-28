/**
 * T406-A test-only Node ESM hooks (PR-A scope).
 *
 * @lumora/core ships TypeScript sources that use NodeNext-style relative ".js"
 * specifiers (tsc and the Next webpack `extensionAlias` both map them to ".ts"),
 * and plain Node cannot load them. These two hooks let tests/e2e/launcher.mjs
 * import the real core composition root:
 *
 *  - resolve: retry a failed ".js" resolution as ".ts";
 *  - load:    transpile that ".ts" source with the repository's own TypeScript
 *             dependency (type-only imports are elided, parameter properties and
 *             enums are emitted), so no Node type-stripping flag is required.
 *
 * They only run inside the launcher process and never affect the application.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import ts from "typescript";

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (!specifier.endsWith(".js")) throw error;
    return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
  }
}

export async function load(url, context, nextLoad) {
  if (!url.endsWith(".ts")) return nextLoad(url, context);

  const fileName = fileURLToPath(url);
  const source = await readFile(fileName, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: false,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      isolatedModules: true,
      verbatimModuleSyntax: false,
      useDefineForClassFields: false
    }
  });

  return { format: "module", shortCircuit: true, source: outputText };
}
