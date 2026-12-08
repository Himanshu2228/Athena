using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

static class AthenaLauncher
{
    [STAThread]
    static int Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string ideRoot = FindIdeRoot(baseDir);
        if (ideRoot == null)
        {
            MessageBox.Show(
                "Could not find Athena.IDE\\.build\\electron\\Athena.IDE.exe relative to:\n" + baseDir,
                "Athena.IDE Launcher",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return 1;
        }
        string electronExe = Path.Combine(ideRoot, ".build", "electron", "Athena.IDE.exe");

        var psi = new ProcessStartInfo
        {
            FileName = electronExe,
            WorkingDirectory = ideRoot,
            UseShellExecute = false
        };

        // Match scripts\code.bat dev environment so Athena.IDE loads out/ and existing user data.
        psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        psi.EnvironmentVariables["NODE_ENV"] = "development";
        psi.EnvironmentVariables["VSCODE_DEV"] = "1";
        psi.EnvironmentVariables["VSCODE_CLI"] = "1";

        var launchArgs = new List<string> { "." };
        bool hasExtensionTestsPath = false;
        foreach (string arg in args)
        {
            if (string.Equals(arg, "--extensionTestsPath", StringComparison.OrdinalIgnoreCase))
            {
                hasExtensionTestsPath = true;
                break;
            }
        }
        if (!hasExtensionTestsPath)
        {
            launchArgs.Add("--disable-extension=vscode.vscode-api-tests");
        }
        foreach (string arg in args)
        {
            launchArgs.Add(QuoteArg(arg));
        }

        psi.Arguments = string.Join(" ", launchArgs);
        Process.Start(psi);
        return 0;
    }

    static string FindIdeRoot(string baseDir)
    {
        foreach (string candidate in new[]
        {
            baseDir,
            Path.GetFullPath(Path.Combine(baseDir, "..")),
            Path.GetFullPath(Path.Combine(baseDir, "..", "Athena.IDE")),
        })
        {
            if (File.Exists(Path.Combine(candidate, ".build", "electron", "Athena.IDE.exe")))
            {
                return candidate;
            }
        }
        return null;
    }

    static string QuoteArg(string arg)
    {
        if (string.IsNullOrEmpty(arg))
        {
            return "\"\"";
        }
        if (arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0)
        {
            return arg;
        }
        return "\"" + arg.Replace("\"", "\\\"") + "\"";
    }
}

