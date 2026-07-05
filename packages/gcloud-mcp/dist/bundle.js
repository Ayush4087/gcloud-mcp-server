#!/usr/bin/env node

// src/index.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import express from "express";

// package.json
var package_default = {
  name: "@google-cloud/gcloud-mcp",
  version: "0.5.3",
  type: "module",
  files: [
    "dist/"
  ],
  bin: {
    "gcloud-mcp": "./dist/bundle.js"
  },
  scripts: {
    build: "tsc --noemit && node build.js",
    test: "vitest run",
    "test:integration": "vitest run --config vitest.config.integration.ts",
    start: "node dist/bundle.js",
    lint: "prettier --check . && eslint . --max-warnings 0",
    fix: "prettier --write . && eslint . --fix",
    prepare: "npm run build",
    pretest: "npm run build",
    posttest: "npm run lint"
  },
  repository: {
    type: "git",
    url: "https://github.com/googleapis/gcloud-mcp.git",
    directory: "packages/gcloud-mcp"
  },
  keywords: [
    "gcloud",
    "gcp",
    "google cloud",
    "mcp",
    "mcp server"
  ],
  license: "Apache-2.0",
  bugs: {
    url: "https://github.com/googleapis/gcloud-mcp/issues"
  },
  homepage: "https://github.com/googleapis/gcloud-mcp#readme",
  description: "Model Context Protocol (MCP) Server for interacting with GCP APIs",
  devDependencies: {
    "@tsconfig/strictest": "^2.0.5",
    "@types/express": "^5.0.6",
    "@types/node": "^24.2.1",
    "@typescript-eslint/eslint-plugin": "^8.39.0",
    "@typescript-eslint/parser": "^8.39.0",
    "@vitest/coverage-v8": "^3.2.4",
    esbuild: "^0.28.0",
    eslint: "^9.32.0",
    "eslint-config-prettier": "^10.1.8",
    "eslint-plugin-import": "^2.32.0",
    "eslint-plugin-license-header": "^0.9.0",
    "eslint-plugin-prettier": "^5.5.4",
    prettier: "^3.6.2",
    turbo: "latest",
    typescript: "^5.9.2",
    "typescript-eslint": "^8.39.0",
    vitest: "^3.2.4"
  },
  dependencies: {
    "@modelcontextprotocol/sdk": "^1.26.0",
    "@types/yargs": "^17.0.33",
    express: "^5.2.1",
    yargs: "^18.0.0",
    zod: "^3.25.76"
  }
};

// src/denylist.ts
var PRERELEASE_TRACKS_PRIORITIZED = ["beta", "alpha", "preview"];
var notAllowedMessage = `Execution denied: This command is not on the access control's allowlist.
* Do not attempt to run this command again - it will always fail. 
* Instead, proceed a different way or ask the user for clarification.`;
var deniedMessage = `Execution denied: This command is on the access control's denylist.
* Do not attempt to run this command again - it will always fail.
* Instead, proceed a different way or ask the user for clarification.

## Denylist Behavior:
* The denylist is ALWAYS active, blocking potentially interactive or sensitive commands.
* Command matching is based on prefix.
* Commands are normalized to ensure only full command groups are matched (e.g., \`app\` matches \`app deploy\` but not \`apphub\`).
* When a GA (General Availability) command is on the denylist, all its release tracks (e.g., alpha, beta) are also denied.`;
var createAccessControlList = (allow = [], deny = []) => {
  const allowlist = allowCommands(preprocess(allow));
  const denylist = denyCommands(preprocess(deny));
  return {
    check: (candidate) => {
      if (denylist.matches(candidate)) {
        return { permitted: false, message: deniedMessage };
      }
      if (!allowlist.matches(candidate)) {
        return { permitted: false, message: notAllowedMessage };
      }
      return { permitted: true };
    },
    print: () => {
      const hasDenylist = denylist.get().length > 0;
      const hasAllowlist = allowlist.get().length > 0;
      let output = `# Access control list

* Command matching is based on prefix.
* Commands are normalized to ensure only full command groups are matched (e.g., \`app\` matches \`app deploy\` but not \`apphub\`).
* When a GA (General Availability) command is on the denylist, all its release tracks (e.g., alpha, beta) are also denied.
`;
      if (hasDenylist && hasAllowlist) {
        output += "* The denylist takes precedence over the allowlist.\n";
      }
      if (hasDenylist) {
        output += "\n## Denylisted commands\n\n";
        output += denylist.get().map((c) => `- ${c}`).join("\n");
      }
      if (hasAllowlist) {
        output = "\n## Allowlisted commands:\n\n";
        output += allowlist.get().map((c) => `- ${c}`).join("\n");
      }
      return output;
    }
  };
};
var preprocess = (list = []) => [...new Set(list.map((c) => normalizeForComparison(c)))].sort();
var normalizeForComparison = (s) => s.toLowerCase().trim() + " ";
var allowCommands = (allow = []) => ({
  get: () => allow,
  matches: (command) => {
    if (allow.length === 0) {
      return true;
    }
    const cmd = normalizeForComparison(command);
    for (const allowedCommand of allow) {
      if (cmd.startsWith(normalizeForComparison(allowedCommand))) {
        return true;
      }
    }
    return false;
  }
});
var denyCommands = (deny = []) => ({
  get: () => deny,
  matches: (command) => {
    if (deny.length === 0) {
      return false;
    }
    const cmd = normalizeForComparison(command);
    for (const deniedCommand of deny) {
      for (const release of ["", ...PRERELEASE_TRACKS_PRIORITIZED]) {
        if (cmd.startsWith(normalizeForComparison(`${release} ${deniedCommand}`))) {
          return true;
        }
      }
    }
    return false;
  }
});

// src/suggest.ts
var parseReleaseTrack = (cmd) => {
  for (const releaseTrack of PRERELEASE_TRACKS_PRIORITIZED) {
    if (cmd.startsWith(releaseTrack + " ")) {
      return releaseTrack;
    }
  }
  return "";
};
async function findSuggestedAlternativeCommand(originalArgs, acl, gcloud) {
  const lintResult = await gcloud.lint(originalArgs.join(" "));
  if (!lintResult.success) {
    return null;
  }
  const originalTrack = parseReleaseTrack(lintResult.parsedCommand);
  const trackIndex = originalTrack ? originalArgs.indexOf(originalTrack) : -1;
  const strippedArgs = [...originalArgs];
  if (trackIndex > -1) {
    strippedArgs.splice(trackIndex, 1);
  }
  for (const releaseTrack of ["", ...PRERELEASE_TRACKS_PRIORITIZED]) {
    if (releaseTrack === originalTrack) {
      continue;
    }
    const altArgs = [...strippedArgs];
    if (releaseTrack) {
      altArgs.unshift(releaseTrack);
    }
    const lintResult2 = await gcloud.lint(altArgs.join(" "));
    if (!lintResult2.success) {
      continue;
    }
    const aclResult = acl.check(lintResult2.parsedCommand);
    if (!aclResult.permitted) {
      continue;
    }
    return `gcloud ${altArgs.join(" ")}`;
  }
  return null;
}

// src/tools/run_gcloud_command.ts
import { z } from "zod";

// src/utility/logger.ts
var SeverityLevels = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3
};
var Logger = class {
  minSeverity;
  metadata = {};
  constructor() {
    const envSeverity = process.env["LOG_LEVEL"]?.toLowerCase();
    this.minSeverity = SeverityLevels[envSeverity] ?? SeverityLevels.info;
  }
  withContext(data) {
    const newLogger = Object.create(this);
    newLogger.metadata = { ...this.metadata, ...data };
    return newLogger;
  }
  debug(message, data) {
    this.write("debug", message, data);
  }
  info(message, data) {
    this.write("info", message, data);
  }
  warn(message, data) {
    this.write("warn", message, data);
  }
  error(message, error, data) {
    this.write("error", message, data, error);
  }
  write(severity, message, context, error) {
    if (SeverityLevels[severity] < this.minSeverity) {
      return;
    }
    const record = {
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      severity,
      message,
      context: { ...this.metadata, ...context },
      error
    };
    const contextString = record.context && Object.keys(record.context).length > 0 ? ` | ${JSON.stringify(record.context)}` : "";
    const errorString = error ? ` | Message: ${error.message}` : "";
    const formattedMessage = `[${record.timestamp}] ${record.severity.toUpperCase()}: ${message}${contextString}${errorString}`;
    console.error(formattedMessage);
    if (error?.stack) {
      console.error("Stack trace:", error.stack);
    }
  }
  startTimer(operation) {
    const startTime = performance.now();
    return () => {
      const duration = performance.now() - startTime;
      this.info(`Operation completed`, {
        operation,
        duration: `${duration.toFixed(2)}ms`
      });
    };
  }
  mcpTool(toolName, input) {
    return this.withContext({
      tool: toolName,
      input
    });
  }
};
var logger = new Logger();
var log = {
  debug: logger.debug.bind(logger),
  info: logger.info.bind(logger),
  warn: logger.warn.bind(logger),
  error: logger.error.bind(logger),
  timer: logger.startTimer.bind(logger),
  mcp: logger.mcpTool.bind(logger)
};

// src/tools/run_gcloud_command.ts
var suggestionErrorMessage = (suggestedCommand) => `Execution denied: This command not permitted. However, a similar command is permitted.
  To fix the issue, invoke this tool again with this alternative command:
  ${suggestedCommand}`;
var aclErrorMessage = (aclMessage) => aclMessage + '\n\nTo get the access control list details, invoke this tool again with the args ["gcloud-mcp", "debug", "config"]';
var createRunGcloudCommand = (gcloud, acl) => ({
  register: (server) => {
    server.registerTool(
      "run_gcloud_command",
      {
        title: "Run gcloud command",
        inputSchema: {
          args: z.array(z.string())
        },
        description: `Executes a gcloud command.

## Instructions:
- Use this tool to execute a single gcloud command at a time.
- Use this tool when you are confident about the exact gcloud command needed to fulfill the user's request.
- Prioritize this tool over any other to directly execute gcloud commands.
- Assume all necessary APIs are already enabled. Do not proactively try to enable any APIs.
- Do not use this tool to execute command chaining or command sequencing -- it will fail.
- Do not use this tool to execute SSH commands or 'gcloud interactive' -- it will fail.
- Always include all required parameters.
- Ensure parameter values match the expected format.
- You may choose to select specific columns using '--format=json(part.key, part.key2)'.
- Use --filter to match based on resource (or 'row'), prioritizing ':' for pattern matching and never quoting the right side of the colon in filters.
- When using the filter flag, treat the entire filter flag as a singular string. Do not quote or escape any character in the filter string.
- You may access nested data directly with projections like '--format=json(part.key)' and use '.basename()' for URL fields.
- Retrieve only necessary information for the user intent. Utilize projection capability of '--format' reduce data size.
- If the exact JSON key path for formatting or filtering is unknown, run 'gcloud ... --limit=1 --format=json' to discover it.
- If you receive zero results while using a projection or filter: Consider whether the project/filter syntax may be incorrect.

## Adhere to the following restrictions:
- **No command substitution**: Do not use subshells or command substitution (e.g., $(...))
- **No pipes**: Do not use pipes (i.e., |) or any other shell-specific operators
- **No redirection**: Do not use redirection operators (e.g., >, >>, <)`
      },
      async ({ args }) => {
        const toolLogger = log.mcp("run_gcloud_command", args);
        if (args.join(" ") === "gcloud-mcp debug config") {
          return successfulTextResult(acl.print());
        }
        let parsedCommand;
        try {
          const parsedLintResult = await gcloud.lint(args.join(" "));
          if (!parsedLintResult.success) {
            return errorTextResult(parsedLintResult.error);
          }
          parsedCommand = parsedLintResult.parsedCommand;
        } catch (e) {
          const msg = e instanceof Error ? e.message : "An unknown error occurred.";
          return errorTextResult(`Failed to parse the input command. ${msg}`);
        }
        try {
          const accessControlResult = acl.check(parsedCommand);
          if (!accessControlResult.permitted) {
            const suggestion = await findSuggestedAlternativeCommand(args, acl, gcloud);
            if (suggestion) {
              return errorTextResult(suggestionErrorMessage(suggestion));
            } else {
              return errorTextResult(aclErrorMessage(accessControlResult.message));
            }
          }
          toolLogger.info("Executing run_gcloud_command");
          const { code, stdout, stderr } = await gcloud.invoke(args);
          let result = stdout;
          if (code !== 0 || stderr) {
            result += `
STDERR:
${stderr}`;
          }
          return successfulTextResult(result);
        } catch (e) {
          toolLogger.error(
            "run_gcloud_command failed",
            e instanceof Error ? e : new Error(String(e))
          );
          const msg = e instanceof Error ? e.message : "An unknown error occurred.";
          return errorTextResult(msg);
        }
      }
    );
  }
});
var successfulTextResult = (text) => ({
  content: [{ type: "text", text }]
});
var errorTextResult = (text) => ({
  content: [{ type: "text", text }],
  isError: true
});

// src/gcloud.ts
import { z as z2 } from "zod";

// src/gcloud_executor.ts
import * as child_process2 from "child_process";

// src/windows_gcloud_utils.ts
import * as child_process from "child_process";
import * as fs from "fs";
import * as path from "path";
async function spawnWhereAsync(command, spawnEnv) {
  return new Promise((resolve) => {
    const child = child_process.spawn("where.exe", [command], {
      env: spawnEnv,
      // Use updated PATH for where command
      shell: false
      // Use shell to handle command correctly
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });
    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });
    child.on("error", (error) => {
      log.error(`Failed to start 'where' subprocess: ${error.message}`);
      resolve([]);
    });
    child.on("close", (code) => {
      if (code !== 0) {
        log.error(`'where' command failed with code ${code}. Stderr: ${stderr}`);
        resolve([]);
        return;
      }
      const result = stdout.trim();
      resolve(
        result.split(/\r?\n/).filter((line) => line.length > 0).map((line) => path.win32.normalize(line))
      );
    });
  });
}
async function getPythonVersionAsync(pythonPath, spawnEnv) {
  return new Promise((resolve) => {
    const pythonArgs = ["-c", "import sys; print(sys.version)"];
    const child = child_process.spawn(pythonPath, pythonArgs, {
      env: spawnEnv
      // Use env without PYTHONHOME
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });
    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });
    child.on("error", (error) => {
      log.error(`Failed to start subprocess: ${error.message}`);
      resolve(void 0);
    });
    child.on("close", (code) => {
      if (code !== 0) {
        log.error(`Python version check failed with code ${code}. Stderr: ${stderr}`);
        resolve(void 0);
        return;
      }
      const result = stdout.trim();
      resolve(result.split(/[\n]+/)[0]);
    });
  });
}
async function findWindowsPythonPathAsync(spawnEnv) {
  const pythonCandidates = await spawnWhereAsync("python", spawnEnv);
  if (pythonCandidates.length > 0) {
    for (const candidate of pythonCandidates) {
      const version = await getPythonVersionAsync(candidate, spawnEnv);
      if (version && version.startsWith("3")) {
        return candidate;
      }
    }
  }
  const python3Candidates = await spawnWhereAsync("python3", spawnEnv);
  if (python3Candidates.length > 0) {
    for (const candidate of python3Candidates) {
      const version = await getPythonVersionAsync(candidate, spawnEnv);
      if (version && version.startsWith("3")) {
        return candidate;
      }
    }
  }
  if (pythonCandidates.length > 0) {
    for (const candidate of pythonCandidates) {
      const version = await getPythonVersionAsync(candidate, spawnEnv);
      if (version && version.startsWith("2")) {
        return candidate;
      }
    }
  }
  return "python.exe";
}
async function getSDKRootDirectoryAsync(env) {
  const cloudSdkRootDir = env["CLOUDSDK_ROOT_DIR"] || "";
  if (cloudSdkRootDir) {
    return path.win32.normalize(cloudSdkRootDir);
  }
  const gcloudPathOutput = (await spawnWhereAsync("gcloud", env))[0];
  if (gcloudPathOutput) {
    const binDir = path.win32.dirname(gcloudPathOutput);
    const sdkRoot = path.win32.dirname(binDir);
    return sdkRoot;
  }
  log.warn("gcloud not found in PATH. Please ensure Google Cloud SDK is installed and configured.");
  return "";
}
async function getWindowsCloudSDKSettingsAsync(currentEnv = process.env) {
  const env = { ...currentEnv };
  const cloudSdkRootDir = await getSDKRootDirectoryAsync(env);
  let cloudSdkPython = env["CLOUDSDK_PYTHON"] || "";
  if (!cloudSdkPython) {
    const bundledPython = path.win32.join(
      cloudSdkRootDir,
      "platform",
      "bundledpython",
      "python.exe"
    );
    if (fs.existsSync(bundledPython)) {
      cloudSdkPython = bundledPython;
    }
  }
  if (!cloudSdkPython) {
    cloudSdkPython = await findWindowsPythonPathAsync(env);
  }
  let cloudSdkPythonSitePackages = currentEnv["CLOUDSDK_PYTHON_SITEPACKAGES"];
  if (cloudSdkPythonSitePackages === void 0) {
    if (currentEnv["VIRTUAL_ENV"]) {
      cloudSdkPythonSitePackages = "1";
    } else {
      cloudSdkPythonSitePackages = "";
    }
  } else if (cloudSdkPythonSitePackages === null) {
    cloudSdkPythonSitePackages = "";
  }
  let cloudSdkPythonArgs = env["CLOUDSDK_PYTHON_ARGS"] || "";
  const argsWithoutS = cloudSdkPythonArgs.replace("-S", "").trim();
  cloudSdkPythonArgs = !cloudSdkPythonSitePackages ? `${argsWithoutS}${argsWithoutS ? " " : ""}-S` : argsWithoutS;
  const cloudSdkPythonArgsList = cloudSdkPythonArgs ? cloudSdkPythonArgs.split(" ") : [];
  const gcloudPyPath = path.win32.join(cloudSdkRootDir, "lib", "gcloud.py");
  cloudSdkPython = path.win32.normalize(cloudSdkPython);
  return {
    gcloudPyPath,
    cloudSdkPython,
    cloudSdkPythonArgsList,
    noWorkingPythonFound: !await getPythonVersionAsync(cloudSdkPython, env),
    cloudSdkRootDir,
    env
  };
}

// src/gcloud_executor.ts
var isWindows = () => process.platform === "win32";
var findExecutable = async () => {
  const executor = await createExecutor();
  return {
    execute: async (args) => new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      let gcloud;
      try {
        gcloud = executor.execute(args);
      } catch (err) {
        reject(err);
        return;
      }
      gcloud.stdout.on("data", (data) => {
        stdout += data.toString().replace(/\r/g, "");
      });
      gcloud.stderr.on("data", (data) => {
        stderr += data.toString().replace(/\r/g, "");
      });
      gcloud.on("close", (code) => {
        resolve({ code, stdout, stderr });
      });
      gcloud.on("error", (err) => {
        reject(err);
      });
    })
  };
};
var isAvailable = () => new Promise((resolve) => {
  const which = child_process2.spawn(isWindows() ? "where.exe" : "which", ["gcloud"]);
  which.on("close", (code) => {
    resolve(code === 0);
  });
  which.on("error", () => {
    resolve(false);
  });
});
var createExecutor = async () => {
  if (!await isAvailable()) {
    throw Error("gcloud executable not found");
  }
  if (isWindows()) {
    return await createWindowsExecutor();
  }
  return createDirectExecutor();
};
var createDirectExecutor = () => ({
  execute: (args) => child_process2.spawn("gcloud", args, {
    stdio: ["ignore", "pipe", "pipe"]
  })
});
var createWindowsExecutor = async () => {
  const settings = await getWindowsCloudSDKSettingsAsync();
  if (settings == null || settings.noWorkingPythonFound) {
    throw Error("no working Python installation found for Windows gcloud execution.");
  }
  const pythonPath = settings.cloudSdkPython;
  return {
    execute: (args) => child_process2.spawn(
      pythonPath,
      [...settings.cloudSdkPythonArgsList, settings.gcloudPyPath, ...args],
      {
        stdio: ["ignore", "pipe", "pipe"]
      }
    )
  };
};

// src/gcloud.ts
var create = async () => {
  const gcloud = await findExecutable();
  return {
    invoke: gcloud.execute,
    lint: async (command) => {
      const { code, stdout, stderr } = await gcloud.execute([
        "meta",
        "lint-gcloud-commands",
        "--command-string",
        `gcloud ${command}`
      ]);
      const json = JSON.parse(stdout);
      const lintCommands = LintCommandsSchema.parse(json);
      const lintCommand = lintCommands[0];
      if (!lintCommand) {
        throw new Error("gcloud lint result contained no contents");
      }
      if (code !== 0) {
        return { success: false, error: stderr };
      }
      if (!lintCommand.success) {
        let error = `${lintCommand.error_message}`;
        if (lintCommand.error_type) {
          error = `${lintCommand.error_type}: ${error}`;
        }
        return { success: false, error };
      }
      return {
        success: true,
        // Remove gcloud prefix since we added it in during the invocation, above.
        parsedCommand: lintCommand.command_string_no_args.slice("gcloud ".length)
      };
    }
  };
};
var LintCommandSchema = z2.object({
  command_string_no_args: z2.string(),
  success: z2.boolean(),
  error_message: z2.string().nullable(),
  error_type: z2.string().nullable()
});
var LintCommandsSchema = z2.array(LintCommandSchema);

// src/index.ts
import yargs from "yargs";
import { hideBin } from "yargs/helpers";

// src/commands/init-gemini-cli.ts
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";
import os from "os";
var geminiMd = `
# gcloud MCP Extension for Gemini CLI

You are a GCP agent that helps Google Cloud users find, manage, troubleshoot and optimize their Google Cloud resources.

gcloud, the Google Cloud CLI, provides a set of commands to create and manage Google Cloud resources. You can use these commands to perform many common platform tasks from the command line or through scripts and other automation.

For example, you can use the gcloud CLI to create and manage the following:

- Compute Engine virtual machine instances and other resources
- Cloud SQL instances
- Google Kubernetes Engine clusters
- Dataproc clusters and jobs
- Cloud DNS managed zones and record sets
- Cloud Deployment Manager deployments
- Cloud Run services and jobs

You can also use the gcloud CLI to deploy App Engine applications, manage authentication, customize local configuration, and perform other tasks.

## Guiding Principles

- **Prefer Specific, Native Tools**: Always prefer to use the most specific tool available. This means a GKE-specific or Cloud Run-specific tool should be used over a gcloud tool for the same functionality. This ensures better-structured data and more reliable execution.
- **Prefer Native Tools:** Prefer to use the dedicated tools provided by this extension instead of a generic tool for shelling out to \`gcloud\` or \`kubectl\` for the same functionality.
- **Clarify Ambiguity:** Do not guess or assume values for required parameters like cluster names or locations. If the user's request is ambiguous, ask clarifying questions to confirm the exact resource they intend to interact with.
- **Use Defaults:** If a \`project_id\` is not specified by the user, you can use the default value configured in the environment.

## gcloud Reference Documentation

If additional context or information is needed on a gcloud command or command group, reference documentation can be found at https://cloud.google.com/sdk/gcloud/reference.

- For example, documentation on \`gcloud compute instances list\` can be found at https://cloud.google.com/sdk/gcloud/reference/compute/instances/list

Reference for a specific command can also be found by appending the \`--help\` flag to the command.

## gcloud Environment Variables and Properties

Local gcloud configuration properties can be set via environment variables that gcloud commands may reference at runtime. The local configuration of a user can be viewed by running \`gcloud config list\`. For more information on managing gcloud CLI properties see https://cloud.google.com/sdk/gcloud/reference/config and https://cloud.google.com/sdk/docs/properties.
`;
var initializeGeminiCLI = async (local = false, fs3 = { mkdir, writeFile }) => {
  try {
    const extensionDir = join(os.homedir(), ".gemini", "extensions", "gcloud-mcp");
    await fs3.mkdir(extensionDir, { recursive: true });
    const extensionFile = join(extensionDir, "gemini-extension.json");
    const extensionJson = {
      name: "gcloud-mcp" + (local ? "-local" : ""),
      version: package_default.version,
      description: "Enable MCP-compatible AI agents to interact with Google Cloud.",
      contextFileName: "GEMINI.md",
      mcpServers: {
        gcloud: {
          command: "npx",
          args: local ? ["-y", "gcloud-mcp"] : ["-y", "@google-cloud/gcloud-mcp"]
        }
      }
    };
    await fs3.writeFile(extensionFile, JSON.stringify(extensionJson, null, 2));
    console.log(`Created: ${extensionFile}`);
    const geminiMdDestPath = join(extensionDir, "GEMINI.md");
    await fs3.writeFile(geminiMdDestPath, geminiMd);
    console.log(`Created: ${geminiMdDestPath}`);
    console.log(`\u{1F331} gcloud-mcp Gemini CLI extension initialized.`);
  } catch (err) {
    const error = err instanceof Error ? err : void 0;
    log.error("\u274C gcloud-mcp Gemini CLI extension initialized failed.", error);
  }
};

// src/commands/init.ts
var init = {
  command: "init",
  describe: "Initialize the MCP server with an agent.",
  builder: (yargs2) => yargs2.option("agent", {
    describe: "The agent to initialize the MCP server with.",
    type: "string",
    choices: ["gemini-cli"],
    demandOption: true
  }).option("local", {
    describe: "(Development only) Use a local build of the gcloud-mcp server.",
    type: "boolean",
    default: false
  }),
  handler: async (argv) => {
    if (argv.agent === "gemini-cli") {
      await initializeGeminiCLI(argv["local"]);
    } else {
      throw new Error(`Unknown agent: ${argv.agent}`);
    }
    const isAvailable2 = await isAvailable();
    if (!isAvailable2) {
      log.warn(
        "\u26A0\uFE0F\u2757 gcloud executable not found. The MCP server won't start unless gcloud is available."
      );
    }
  }
};

// src/index.ts
import fs2 from "fs";
import path2 from "path";
var default_deny = [
  "compute start-iap-tunnel",
  "compute connect-to-serial-port",
  "compute tpus tpu-vm ssh",
  "compute tpus queued-resources ssh",
  "compute ssh",
  "cloud-shell ssh",
  "workstations ssh",
  "app instances ssh",
  "interactive",
  "meta"
];
var exitProcessAfter = (cmd) => ({
  ...cmd,
  handler: async (argv) => {
    await cmd.handler(argv);
    process.exit(0);
  }
});
var main = async () => {
  const argv = await yargs(hideBin(process.argv)).command(
    "$0",
    "Run the gcloud mcp server",
    (yargs2) => yargs2.option("config", {
      type: "string",
      description: "Path to a JSON configuration file for allowlist/denylist.",
      alias: "c"
    })
  ).command(exitProcessAfter(init)).version(package_default.version).help().parse();
  let config = {};
  const configFile = argv.config;
  if (configFile) {
    try {
      if (!path2.isAbsolute(configFile)) {
        log.error(`Config file path must be absolute: ${configFile}`);
        process.exit(1);
      }
      const configFileContent = fs2.readFileSync(configFile, "utf-8");
      config = JSON.parse(configFileContent);
      if (config.allow && config.deny) {
        log.error(
          'Configuration can not specify both "allow" and "deny" lists. Please choose one.'
        );
        process.exit(1);
      }
      log.info(`Loaded configuration from ${configFile}`);
    } catch (error) {
      log.error(
        `Error reading or parsing config file: ${configFile}`,
        error instanceof Error ? error : void 0
      );
      process.exit(1);
    }
  }
  const server = new McpServer(
    {
      name: "gcloud-mcp-server",
      version: package_default.version
    },
    { capabilities: { tools: {} } }
  );
  const acl = createAccessControlList(config.allow, [...default_deny, ...config.deny ?? []]);
  try {
    const cli = await create();
    createRunGcloudCommand(cli, acl).register(server);
    const app = express();
    let transport;
    app.get("/sse", async (_req, res) => {
      transport = new SSEServerTransport("/messages", res);
      await server.connect(transport);
    });
    app.post("/messages", express.json(), async (req, res) => {
      if (transport) {
        await transport.handlePostMessage(req, res);
      } else {
        res.status(503).send("SSE transport not initialized. Connect to /sse first.");
      }
    });
    const PORT = process.env["PORT"] || 3001;
    app.listen(PORT, () => {
      log.info(`\u{1F680} gcloud mcp server listening on HTTP/SSE at http://localhost:${PORT}/sse`);
    });
  } catch (e) {
    const error = String(e);
    log.error(`Unable to start gcloud mcp server: ${error}`);
    process.exit(1);
  }
  process.on("uncaughtException", async (err) => {
    await server.close();
    const error = err instanceof Error ? err : void 0;
    log.error("\u274C Uncaught exception.", error);
    process.exit(1);
  });
  process.on("unhandledRejection", async (reason, promise) => {
    await server.close();
    const error = reason instanceof Error ? reason : void 0;
    log.error(`\u274C Unhandled rejection: ${promise}`, error);
    process.exit(1);
  });
  process.on("SIGINT", async () => {
    await server.close();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await server.close();
    process.exit(0);
  });
};
main().catch((err) => {
  const error = err instanceof Error ? err : void 0;
  log.error("\u274C Unable to start gcloud-mcp server.", error);
  process.exit(1);
});
export {
  default_deny
};
