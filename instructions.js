/* Fullscreen entry used by both tasks, independent of the task response handlers. */
(function (global) {
    'use strict';
    const byId = id => document.getElementById(id);
    const bridge = () => global.CDTMerged?.jatosBridge();
    const isFullscreen = () => Boolean(bridge()?.isInstructionFullscreen?.() || document.fullscreenElement);
    function render(switchScreen) {
        switchScreen(isFullscreen() ? 'instructions' : 'instruction_entry');
    }
    function bind(switchScreen, isInstructionPhase) {
        const button = byId('enter-instruction-fullscreen');
        const status = byId('instruction-fullscreen-error');
        button.addEventListener('click', async () => {
            if (!isInstructionPhase() || button.disabled) return;
            button.disabled = true;
            status.textContent = '';
            try {
                if (!isFullscreen()) {
                    const wrapper = bridge();
                    if (wrapper) await wrapper.requestInstructionFullscreen();
                    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
                }
                if (!isFullscreen()) throw new Error('Fullscreen not active');
                if (isInstructionPhase()) render(switchScreen);
            } catch (_) {
                status.textContent = '浏览器未进入全屏。请使用 Chrome 或 Edge，并点击上方按钮重试。';
            } finally {
                button.disabled = false;
            }
        });
    }
    global.CLTInstructionDisplay = { bind, isFullscreen, render };
})(window);
