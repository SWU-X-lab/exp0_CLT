/* 合并实验的新色配额单独随机化，不改变 trial 排程或消耗刺激随机流。 */
(function (global) {
    'use strict';

    function assign(trials, paletteSize, participantSeed, taskSalt) {
        let state = (participantSeed ^ taskSalt) >>> 0;
        const shuffle = array => {
            for (let i = array.length - 1; i > 0; --i) {
                state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
                const j = Math.floor(state / 0x100000000 * (i + 1));
                [array[i], array[j]] = [array[j], array[i]];
            }
            return array;
        };
        const eligible = trials.filter(trial => trial.change === 1);
        const palette = shuffle(Array.from({ length: paletteSize }, (_, index) => index));
        const colors = shuffle(Array.from({ length: eligible.length }, (_, index) => palette[index % paletteSize]));
        eligible.forEach((trial, index) => { trial.replacementColor = colors[index]; });
    }

    const api = { assign };
    global.CLTReplacementColors = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
