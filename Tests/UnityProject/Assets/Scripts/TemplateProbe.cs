using System.Collections;
using System.Runtime.InteropServices;
using UnityEngine;

// The test "game": a turning cube over a slowly shifting background. It reports its render size every frame to the
// page, and reports content progress and hides the loader like a game with PageLoader.jslib would.
public class TemplateProbe : MonoBehaviour
{
#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] private static extern void TemplateProbeReport(float progress);
    [DllImport("__Internal")] private static extern void TemplateProbeHide();
    [DllImport("__Internal")] private static extern void TemplateProbeScreen(int width, int height, int frame);
#else
    private static void TemplateProbeReport(float progress) { }
    private static void TemplateProbeHide() { }
    private static void TemplateProbeScreen(int width, int height, int frame) { }
#endif

    private int lastWidth;
    private int lastHeight;
    private Camera view;

    private IEnumerator Start()
    {
        view = Camera.main;
        const int steps = 5;
        for (int step = 1; step <= steps; step++)
        {
            yield return new WaitForSecondsRealtime(0.4f);
            TemplateProbeReport(step / (float)steps);
        }
        TemplateProbeHide();
    }

    private void Update()
    {
        transform.Rotate(20f * Time.deltaTime, 30f * Time.deltaTime, 0f);
        if (view != null) view.backgroundColor = Color.HSVToRGB(Mathf.Repeat(Time.time * 0.05f, 1f), 0.5f, 0.35f);
        if (Screen.width != lastWidth || Screen.height != lastHeight)
        {
            lastWidth = Screen.width;
            lastHeight = Screen.height;
            Debug.Log("[TemplateProbe] screen " + lastWidth + "x" + lastHeight);
        }
        TemplateProbeScreen(Screen.width, Screen.height, Time.frameCount);
    }
}
