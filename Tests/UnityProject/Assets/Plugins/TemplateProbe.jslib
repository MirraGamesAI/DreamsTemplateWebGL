// Page side of TemplateProbe.cs: the loader calls a game makes, and the render size for the browser checks.
mergeInto(LibraryManager.library, {
    TemplateProbeReport: function (progress) {
        if (window.pageLoader) window.pageLoader.setContentProgress(progress);
    },
    TemplateProbeHide: function () {
        if (window.pageLoader) window.pageLoader.hide();
    },
    TemplateProbeScreen: function (width, height, frame) {
        window.templateProbe = { width: width, height: height, frame: frame, time: performance.now() };
    }
});
