import merge from 'lodash.merge'
import * as ApacheECharts from 'echarts'
import { numberFormatter } from './number-format.js'

// Formatters and custom-series renderItem functions ported from the ECharts
// gallery reference the global `echarts` namespace (echarts.format.addCommas,
// echarts.graphic.clipRectByRect, echarts.number.linearMap, echarts.color.lift,
// …). reviveJs builds those functions with `new Function`, whose body runs in
// GLOBAL scope — it can't see this module's `ApacheECharts` binding, only
// globals. Expose the module as the conventional `echarts` global (exactly what
// ECharts' own UMD/CDN build does) so those ported expressions resolve.
if (typeof globalThis !== 'undefined' && globalThis.echarts == null) {
    globalThis.echarts = ApacheECharts
}

// Replace {__js__: '<expr>'} markers with real JS values (functions or numeric
// literals) emitted by the PHP option model. Returns a fresh structure so the
// marker-form baseOptions stays reusable for re-theming. Mirrors the security
// posture of the old extraJsOptions channel: expressions originate from our own
// server-side option model, not user input.
export function reviveJs(node) {
    if (Array.isArray(node)) {
        return node.map(reviveJs)
    }
    if (node && typeof node === 'object') {
        const keys = Object.keys(node)
        if (keys.length === 1 && keys[0] === '__number__') {
            return numberFormatter(node.__number__)
        }
        if (keys.length === 1 && keys[0] === '__js__') {
            try {
                return new Function('return (' + node.__js__ + ')')()
            } catch (e) {
                return node.__js__
            }
        }
        const out = {}
        for (const key of keys) {
            out[key] = reviveJs(node[key])
        }
        return out
    }
    return node
}

// ECharts keeps registered locales by name; each bundle registers the panel's
// locale (month and day names, toolbox, legend and aria strings) once.
const registeredLocales = new Set()

// Registers `{ name, strings }` from the server and returns the name to pass
// to echarts.init, or undefined to keep ECharts' default locale.
export function useLocale(locale) {
    if (!locale || !locale.name) {
        return undefined
    }
    if (!registeredLocales.has(locale.name)) {
        ApacheECharts.registerLocale(locale.name, locale.strings)
        registeredLocales.add(locale.name)
    }
    return locale.name
}

// Calls onResize when the element's size really changes. ResizeObserver also
// reports every element once right after observe(); answering that with
// chart.resize() re-renders without animation and cuts the initial animation
// short — a gauge pointer jumped straight to its value while the number
// still counted up.
export function observeResize(el, onResize) {
    let size = [el.clientWidth, el.clientHeight]

    const observer = new ResizeObserver(() => {
        const next = [el.clientWidth, el.clientHeight]
        if (next[0] !== size[0] || next[1] !== size[1]) {
            size = next
            onResize()
        }
    })
    observer.observe(el)

    return observer
}

export function isDarkMode() {
    return document.documentElement.classList.contains('dark')
}

// Explicit, minimal dark overrides — NOT ECharts' built-in 'dark' theme (which would
// also change tooltip/background/series defaults and drift from visual parity).
export function darkOverrides(base) {
    const text = '#d1d5db' // gray-300
    const axis = '#9ca3af' // gray-400
    const split = 'rgba(255, 255, 255, 0.08)'

    // An axis whose own config sets a colour (a chart with several units
    // colours each value axis like its series) keeps it.
    const axisStyleFor = (config) => {
        const own = config || {}
        const style = { splitLine: { lineStyle: { color: split } } }
        if (!own.axisLabel?.color) {
            style.axisLabel = { color: axis }
        }
        if (!own.axisLine?.lineStyle?.color) {
            style.axisLine = { lineStyle: { color: split } }
        }
        return style
    }

    const overrides = {
        // The chart background stays transparent (the card shows through), so
        // ECharts would take the chart for a light one: every label drawn
        // outside its element without a colour of its own (a mark line's
        // version, a mark area's name, an end label) got dark text in a thick
        // white outline. Saying the chart is dark gives such labels light text
        // in a dark outline instead.
        darkMode: true,
        textStyle: { color: text },
        tooltip: {
            backgroundColor: '#1f2937', // gray-800
            borderColor: '#374151', // gray-700
            textStyle: { color: text },
        },
    }

    // Style the legend and title only when the chart has them: merging a bare
    // `legend` override into an option without one CREATES a legend (listing every
    // funnel step or map region, and switching on map legend symbols).
    const legendStyle = { textStyle: { color: text } }
    if (Array.isArray(base.legend)) {
        overrides.legend = base.legend.map(() => legendStyle)
    } else if (base.legend) {
        overrides.legend = legendStyle
    }

    const titleStyle = {
        textStyle: { color: text },
        subtextStyle: { color: axis },
    }
    if (Array.isArray(base.title)) {
        overrides.title = base.title.map(() => titleStyle)
    } else if (base.title) {
        overrides.title = titleStyle
    }

    // Only touch axes when the chart actually has them (pie/treemap/gauge have none),
    // so we never inject a phantom cartesian axis. A multi-axis chart (dual-Y etc.)
    // gets one override entry per axis — ECharts matches an axis-option ARRAY to the
    // axis ARRAY by index.
    // Cartesian + polar + single axes all carry labels that need lightening on
    // a dark panel. Each may be a single object or (multi-axis) an array.
    for (const key of [
        'xAxis',
        'yAxis',
        'angleAxis',
        'radiusAxis',
        'singleAxis',
    ]) {
        const axis = base[key]
        if (Array.isArray(axis)) {
            overrides[key] = axis.map(axisStyleFor)
        } else if (axis) {
            overrides[key] = axisStyleFor(axis)
        }
    }

    // Parallel coordinates: the parallelAxis array AND the parallel component's
    // parallelAxisDefault carry axis names/labels/lines that need lightening on
    // a dark panel (darkOverrides otherwise only covers cartesian/polar/single
    // axes). The axis LINE stays visible (gray) — it's the main vertical axis,
    // not a faint gridline.
    const parallelAxisStyle = {
        nameTextStyle: { color: text },
        axisLabel: { color: axis },
        axisLine: { lineStyle: { color: axis } },
        axisTick: { lineStyle: { color: split } },
        splitLine: { lineStyle: { color: split } },
    }
    if (base.parallelAxis) {
        overrides.parallelAxis = Array.isArray(base.parallelAxis)
            ? base.parallelAxis.map(() => parallelAxisStyle)
            : parallelAxisStyle
    }
    if (base.parallel) {
        overrides.parallel = { parallelAxisDefault: parallelAxisStyle }
    }

    // Slider data zooms: the frame, handle labels and the data shadow default to
    // light greys that glare on a dark panel. Inside zooms have no chrome.
    if (base.dataZoom) {
        const zoomStyle = (zoom) =>
            zoom && zoom.type === 'slider'
                ? {
                      borderColor: split,
                      textStyle: { color: axis },
                      dataBackground: {
                          lineStyle: { color: axis },
                          areaStyle: { color: split },
                      },
                  }
                : {}
        overrides.dataZoom = Array.isArray(base.dataZoom)
            ? base.dataZoom.map(zoomStyle)
            : zoomStyle(base.dataZoom)
    }

    // visualMap piece/range labels also sit on the panel.
    if (base.visualMap) {
        const visualMapStyle = { textStyle: { color: text } }
        overrides.visualMap = Array.isArray(base.visualMap)
            ? base.visualMap.map(() => visualMapStyle)
            : visualMapStyle
    }

    // Series labels spill onto the dark panel (sunburst leaf labels, pie/graph
    // "outside" labels, scatter point labels, …). Their light-mode default is
    // dark text with a light "readability halo" — on a dark panel that turns
    // invisible and the white halo glows. Lighten the text and FLIP the halo
    // dark: light text + a dark outline reads on both a bright series element
    // (a coloured arc/slice) AND the dark panel, without the ugly white glow.
    // Only color + text-border are set — position/formatter/rich/etc. untouched,
    // and this merges by index with any per-series override above (e.g. heatmap).
    // A colour the developer set explicitly is kept, and treemap labels are left
    // alone entirely: they always sit inside their (coloured) tile, never on the panel.
    if (Array.isArray(base.series)) {
        overrides.series = base.series.map((series, i) => {
            if (series && series.type === 'treemap') {
                return (overrides.series && overrides.series[i]) || {}
            }

            const ownColor = series && series.label && series.label.color

            return merge(
                {},
                (overrides.series && overrides.series[i]) || {},
                {
                    label: ownColor
                        ? {}
                        : {
                              color: text,
                              textBorderColor: 'rgba(0, 0, 0, 0.55)',
                          },
                    labelLine: { lineStyle: { color: axis } },
                },
                markLabelStyle(series, text),
            )
        })
    }

    return overrides
}

// Mark line and mark area labels and a line's end label sit on the panel,
// beside the line or above the band (a deployment's version, a threshold's
// name, the last value). On a dark panel they take the panel's text colour
// and, like the legend, no outline at all: a label with a colour of its own is
// drawn without one. Only what a series has is styled (a bare `markLine` would
// add an empty component), and a colour the developer set is kept.
function markLabelStyle(series, text) {
    const style = {}

    for (const key of ['markLine', 'markArea']) {
        const mark = series && series[key]
        if (mark && !(mark.label && mark.label.color)) {
            style[key] = { label: { color: text } }
        }
    }

    const endLabel = series && series.endLabel
    if (endLabel && !endLabel.color) {
        style.endLabel = { color: text }
    }

    return style
}

// The first non-transparent background up the DOM from the chart — i.e. the card
// the chart sits in. Used so heatmap cell gaps blend with the panel in any theme.
// Accepts either a CSS selector (widget passes its chartId) or a DOM element
// (the column passes the cell element directly).
export function panelBackground(selectorOrElement) {
    let node =
        typeof selectorOrElement === 'string'
            ? document.querySelector(selectorOrElement)
            : selectorOrElement
    while (node) {
        const bg = getComputedStyle(node).backgroundColor
        if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            return bg
        }
        node = node.parentElement
    }
    return null
}

// Series whose default border is white (`#fff`), drawn as the gap between
// segments — a glaring white frame on a dark panel.
const PANEL_BORDER_SERIES = ['treemap', 'sunburst', 'pie', 'funnel']

// Gauge parts meant to read as holes: the anchor (filled white by default)
// and ticks drawn across the colour band (a negative `distance`). Without a
// colour of their own they take the panel background, so they stay holes on
// a dark panel instead of glaring white.
function gaugePanelStyle(series, panelBg) {
    const style = {}

    const anchor = series.anchor
    if (
        anchor &&
        anchor.show &&
        !(anchor.itemStyle && anchor.itemStyle.color)
    ) {
        style.anchor = { itemStyle: { color: panelBg } }
    }

    for (const key of ['axisTick', 'splitLine']) {
        const part = series[key]
        if (
            part &&
            typeof part === 'object' &&
            part.distance < 0 &&
            !(part.lineStyle && part.lineStyle.color)
        ) {
            style[key] = { lineStyle: { color: panelBg } }
        }
    }

    return style
}

export function applyTheme(base, panelBg) {
    let overrides = {}

    // Heatmaps draw white gaps between cells by default; recolour the cell borders
    // to the panel background so they blend in both light and dark mode. Treemap,
    // sunburst, pie and funnel gaps get the same treatment unless a border colour
    // is set, and so do the gauge's anchor and cut ticks (gaugePanelStyle).
    if (panelBg && Array.isArray(base.series)) {
        const series = base.series.map((s) => {
            if (!s) {
                return {}
            }

            if (s.type === 'gauge') {
                return gaugePanelStyle(s, panelBg)
            }

            const ownBorder = s.itemStyle && s.itemStyle.borderColor

            return s.type === 'heatmap' ||
                (PANEL_BORDER_SERIES.includes(s.type) && !ownBorder)
                ? { itemStyle: { borderColor: panelBg } }
                : {}
        })

        if (series.some((s) => Object.keys(s).length)) {
            overrides.series = series
        }
    }

    if (isDarkMode()) {
        overrides = merge(overrides, darkOverrides(base))
    }

    return Object.keys(overrides).length ? merge({}, base, overrides) : base
}
