using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

// Builds the template test scene for WebGL in batch mode, one or more scenarios per editor launch:
// Unity.exe -batchmode -buildTarget WebGL -projectPath <copy> -executeMethod TemplateBuild.Run
//     -scenario universal,youtube -output <folder>
// Every template variable is set on every build, so scenarios never leak into each other. Each scenario logs one line
// "[TemplateBuild] <scenario>: <result> <seconds> s" that Tests/Tools/build-matrix.mjs reads.
public static class TemplateBuild
{
    private const string ScenePath = "Assets/Scenes/TemplateTest.unity";
    private const string Template = "PROJECT:DreamsTemplate";

    private static readonly string[] Variables =
    {
        "PAGE_TITLE", "CRAZYGAMES_SDK", "GAMEDISTRIBUTION_GAME_ID", "YOUTUBE_PLAYABLES", "SHOW_LOGO", "LOADER_WAITS_FOR_GAME", "PORTRAIT_ONLY",
        "LANDSCAPE_ONLY", "MOBILE_PORTRAIT_ASPECT_RATIO", "MOBILE_LANDSCAPE_ASPECT_RATIO", "DESKTOP_ASPECT_RATIO",
        "DESKTOP_MAX_ASPECT_RATIO", "MATCH_WEBGL_TO_CANVAS_SIZE", "AUTO_SYNC_PERSISTENT_DATA_PATH", "DEVICE_PIXEL_RATIO",
    };

    private sealed class Scenario
    {
        public WebGLCompressionFormat Compression = WebGLCompressionFormat.Brotli;
        public bool DecompressionFallback = true;
        public bool ProgressiveAssetLoading;
        public bool Unregistered;
        public Dictionary<string, string> Values = new Dictionary<string, string>();
    }

    private static Dictionary<string, Scenario> Scenarios()
    {
        Dictionary<string, string> With(params string[] pairs)
        {
            var values = new Dictionary<string, string> { ["DESKTOP_ASPECT_RATIO"] = "16/9" };
            for (int index = 0; index + 1 < pairs.Length; index += 2) values[pairs[index]] = pairs[index + 1];
            return values;
        }

        return new Dictionary<string, Scenario>
        {
            ["universal"] = new Scenario { Values = With() },
            ["uncompressed"] = new Scenario { Compression = WebGLCompressionFormat.Disabled, DecompressionFallback = false, Values = With() },
            ["logo-off"] = new Scenario { Values = With("SHOW_LOGO", "false") },
            ["wait"] = new Scenario { Values = With("LOADER_WAITS_FOR_GAME", "true") },
            ["portrait"] = new Scenario { Values = With("PORTRAIT_ONLY", "true", "DESKTOP_ASPECT_RATIO", "9/16", "MOBILE_LANDSCAPE_ASPECT_RATIO", "9/16") },
            ["gamedistribution"] = new Scenario { Values = With("GAMEDISTRIBUTION_GAME_ID", "0123456789abcdef0123456789abcdef") },
            // The MirraSDK5 YouTube build processor disables compression and zips .data and .wasm after the build;
            // build-matrix.mjs does the zipping here.
            ["youtube"] = new Scenario { Compression = WebGLCompressionFormat.Disabled, DecompressionFallback = false, Values = With("YOUTUBE_PLAYABLES", "true") },
            // Unity 6.6 names progressive data files in its virtual file system after their URLs and strips only .gz and
            // .br, so Decompression Fallback (.unityweb) breaks the engine start with any template: built uncompressed.
            ["progressive"] = new Scenario { ProgressiveAssetLoading = true, Compression = WebGLCompressionFormat.Disabled, DecompressionFallback = false, Values = With() },
            ["youtube-progressive"] = new Scenario { ProgressiveAssetLoading = true, Compression = WebGLCompressionFormat.Disabled, DecompressionFallback = false, Values = With("YOUTUBE_PLAYABLES", "true") },
            // A project that never selected the template in Player Settings: no variable registered, defaults only.
            ["unregistered"] = new Scenario { Unregistered = true },
        };
    }

    public static void Run()
    {
        int exitCode = 0;
        try
        {
            string[] names = (Argument("-scenario") ?? "universal").Split(',').Select(name => name.Trim()).Where(name => name.Length > 0).ToArray();
            string outputRoot = Path.GetFullPath(Argument("-output") ?? "Builds");
            Dictionary<string, Scenario> scenarios = Scenarios();
            EnsureScene();
            foreach (string name in names)
            {
                if (!scenarios.TryGetValue(name, out Scenario scenario)) throw new ArgumentException("Unknown scenario: " + name);
                if (scenario.ProgressiveAssetLoading && !SetProgressiveAssetLoading(true))
                {
                    Debug.Log("[TemplateBuild] " + name + ": Skipped 0 s (no progressive asset loading in this editor)");
                    continue;
                }
                try
                {
                    Configure(scenario);
                    string output = Path.Combine(outputRoot, name);
                    if (Directory.Exists(output)) Directory.Delete(output, true);
                    var options = new BuildPlayerOptions
                    {
                        scenes = new[] { ScenePath },
                        locationPathName = output,
                        target = BuildTarget.WebGL,
                        options = BuildOptions.None,
                    };
                    BuildReport report = BuildPipeline.BuildPlayer(options);
                    Debug.Log("[TemplateBuild] " + name + ": " + report.summary.result + " " + report.summary.totalTime.TotalSeconds.ToString("0.0") + " s");
                    if (report.summary.result != BuildResult.Succeeded) exitCode = 1;
                }
                finally
                {
                    if (scenario.ProgressiveAssetLoading) SetProgressiveAssetLoading(false);
                }
            }
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            exitCode = 1;
        }
        EditorApplication.Exit(exitCode);
    }

    private static string Argument(string name)
    {
        string[] arguments = Environment.GetCommandLineArgs();
        int index = Array.IndexOf(arguments, name);
        return index >= 0 && index + 1 < arguments.Length ? arguments[index + 1] : null;
    }

    // The scene is generated in each per-version project copy, so no version-specific scene file is committed.
    private static void EnsureScene()
    {
        if (File.Exists(ScenePath)) return;
        Directory.CreateDirectory(Path.GetDirectoryName(ScenePath));
        var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
        GameObject cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
        cube.name = "Probe";
        cube.transform.localScale = Vector3.one * 3f;
        cube.AddComponent<TemplateProbe>();
        EditorSceneManager.SaveScene(scene, ScenePath);
    }

    private static void Configure(Scenario scenario)
    {
        PlayerSettings.companyName = "Dreams";
        PlayerSettings.productName = "Template Test";
        PlayerSettings.bundleVersion = "1.0.0";
        PlayerSettings.SplashScreen.show = false;
        PlayerSettings.WebGL.template = Template;
        PlayerSettings.WebGL.compressionFormat = scenario.Compression;
        PlayerSettings.WebGL.decompressionFallback = scenario.DecompressionFallback;
        PlayerSettings.WebGL.dataCaching = false;
        PlayerSettings.WebGL.nameFilesAsHashes = false;
        SetStatic(typeof(PlayerSettings.WebGL), "showDiagnostics", false);
        // The unregistered scenario runs in its own project copy that never registers a name, like a project that never
        // opened the template in Player Settings. Clearing the names in a used copy would not do: stored values stay.
        if (!scenario.Unregistered)
        {
            RegisterTemplateKeys(Variables);
            foreach (string variable in Variables)
            {
                PlayerSettings.SetTemplateCustomValue(variable, scenario.Values.TryGetValue(variable, out string value) ? value : "");
            }
        }
        Debug.Log("[TemplateBuild] registered template variables: " + TemplateKeys().Length);
        SetCodeOptimization("BuildTimes");
    }

    // Unity passes a custom variable to the template only when its name is registered, which the Player Settings window
    // does when the template is selected there; SetTemplateCustomValue ignores names that are not registered. Batch
    // builds register the names through the internal PlayerSettings.templateCustomKeys.
    private static PropertyInfo TemplateKeysProperty()
    {
        PropertyInfo keys = typeof(PlayerSettings).GetProperty("templateCustomKeys", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
        if (keys == null || !keys.CanWrite || keys.PropertyType != typeof(string[])) throw new InvalidOperationException("PlayerSettings.templateCustomKeys is missing in this editor");
        return keys;
    }

    private static string[] TemplateKeys()
    {
        return (string[])TemplateKeysProperty().GetValue(null) ?? new string[0];
    }

    private static void RegisterTemplateKeys(string[] names)
    {
        TemplateKeysProperty().SetValue(null, names.Union(TemplateKeys()).Distinct().ToArray());
    }

    // Unity 6.6 adds a progressive asset loading switch; older editors have none.
    private static bool SetProgressiveAssetLoading(bool enabled)
    {
        foreach (Type type in typeof(PlayerSettings).GetNestedTypes(BindingFlags.Public))
        {
            if (SetStatic(type, "progressiveAssetLoading", enabled)) return true;
        }
        return false;
    }

    // Code optimization lives in UnityEditor.WebGL.UserBuildSettings from 2022.1; set it where it exists.
    private static void SetCodeOptimization(string value)
    {
        foreach (Assembly assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            Type type = assembly.GetType("UnityEditor.WebGL.UserBuildSettings", false);
            PropertyInfo property = type == null ? null : type.GetProperty("codeOptimization", BindingFlags.Public | BindingFlags.Static);
            if (property == null || !property.PropertyType.IsEnum || !Enum.GetNames(property.PropertyType).Contains(value)) continue;
            property.SetValue(null, Enum.Parse(property.PropertyType, value));
            return;
        }
    }

    private static bool SetStatic(Type type, string name, object value)
    {
        PropertyInfo property = type.GetProperty(name, BindingFlags.Public | BindingFlags.Static);
        if (property == null || !property.CanWrite || property.PropertyType != value.GetType()) return false;
        property.SetValue(null, value);
        return true;
    }
}
