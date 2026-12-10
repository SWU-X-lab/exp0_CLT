/* Instructions are readable immediately; fullscreen is requested at task start. */
(function (global) {
    'use strict';
    const bridge = () => global.CDTMerged?.jatosBridge();
    const isFullscreen = () => Boolean(bridge()?.isInstructionFullscreen?.() || document.fullscreenElement);
    function render(switchScreen) {
        switchScreen('instructions');
    }
    async function enter() {
        if (!isFullscreen()) {
            try {
                const wrapper = bridge();
                if (wrapper) await wrapper.requestInstructionFullscreen();
                else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
            } catch (_) { /* The start button remains available for retry. */ }
        }
        if (!isFullscreen()) throw new Error('浏览器未进入全屏。请允许全屏后重试。');
    }
    global.CLTInstructionDisplay = { enter, isFullscreen, render };
})(window);
