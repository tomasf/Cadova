import * as THREE from "three";
import { ViewportControls } from "./navigation.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { ModelBuilder, CancelledError } from "./builder.js";
import { read3MF } from "./threemf.js";
import { readPreview } from "./preview.js";
import { ViewportGrid } from "./grid.js";
import { OriginAxes, AxisIndicator } from "./axes.js";
import { frameIsometric } from "./camera.js";
import { ViewportRenderer } from "./rendering.js";
import { setupLighting } from "./lighting.js";

const $ = (id) => document.getElementById(id);

// The models and their parameters come from the model itself, listed once it has loaded. A
// parameter is identified by an opaque key, which only has to agree with the model built along with
// this page. The key stands for where the parameter is declared, so models that use the same
// declaration share its value, such as one declared for a whole project. Only changed values are
// kept, by key; everything else has its default. Values aren't kept in the address, since a link
// would outlive the keys.
//
// Which parameters a model uses can depend on its values, such as a choice of shape that each has
// parameters of its own, so every preview reports the ones it used, and the form follows. A model's
// `parameters` are the ones it uses now, and `known` every one it has used, whose changed values are
// kept while they're hidden.
let catalog, models, model;
const changed = {};

// MARK: Form

const form = $("parameters");
const controls = new Map();
const tabs = new Map();

// Sets the page up for the model chosen by the page's cadova-model meta tag, or else every model that
// has parameters, with a tab for each
function setUp(listing) {
    catalog = listing;
    const chosen = document.querySelector('meta[name="cadova-model"]')?.content;
    models = catalog.models.filter((m) => chosen ? m.name === chosen : m.parameters.length > 0);
    if (!models.length) throw new Error(chosen ? `The model "${chosen}" wasn't found.` : "No model has parameters to customize.");
    for (const m of models) m.known = new Map(m.parameters.map((parameter) => [parameter.key, parameter]));

    const hash = new URLSearchParams(location.hash.slice(1));
    model = models.find((m) => m.name === hash.get("model")) ?? models[0];
    writeHash(); // anything else in the address, such as values from an older link, doesn't apply

    const single = models.length === 1;
    showHeader();

    if (!single && models.length > tabLimit) {
        setUpMenu();
    } else if (!single) {
        for (const m of models) {
            const tab = Object.assign(document.createElement("button"), { type: "button", textContent: tabTitle(m) });
            tab.setAttribute("role", "tab");
            tab.addEventListener("click", () => select(m));
            $("models").append(tab);
            tabs.set(m, tab);
        }
        $("models").hidden = false;
    }
    showForm();
}

// The page's text when nothing describes the model
const defaultSubtitle = $("subtitle").textContent;

// The heading and introduction, a single model's own, or with several, the project's, and the byline
// of the model on show. Without a title from metadata, the page is named after the model, or for
// several, the product.
function showHeader() {
    const single = models.length === 1;
    const product = document.querySelector('meta[name="cadova-product"]')?.content;
    const title = single
        ? model.title ?? humanize(model.name.split("/").pop())
        : catalog.title ?? (product ? humanize(product) : "Customizer");
    document.title = `${title} customizer`;
    $("title").textContent = title;
    setRichText($("subtitle"), (single ? model.description : catalog.description) ?? defaultSubtitle);
    showByline();
}

// Who made the model on show, its license, and where its source is, if the page was given that
function showByline() {
    const byline = $("byline");
    byline.replaceChildren();
    const parts = [];
    const author = model.author ?? catalog.author;
    if (author) parts.push(`By ${author}`);
    const license = model.license ?? catalog.license;
    if (license) parts.push(/licen[cs]e/i.test(license) ? license : `${license} License`);
    const source = document.querySelector('meta[name="cadova-source"]')?.content;
    if (source) parts.push(Object.assign(document.createElement("a"), { href: source, textContent: "Source code", target: "_blank", rel: "noopener" }));
    parts.forEach((part, index) => byline.append(...(index ? [" · ", part] : [part])));
    byline.hidden = parts.length === 0;
}

// Fills an element with text, keeping its line breaks and making web addresses into links. The text
// comes from the model, so it's added as text, never as markup.
function setRichText(element, text) {
    element.replaceChildren();
    text.split("\n").forEach((line, index) => {
        if (index) element.append(document.createElement("br"));
        let end = 0;
        for (const match of line.matchAll(/https?:\/\/[^\s<>"]+/g)) {
            // Punctuation after an address usually ends the sentence, and a closing parenthesis
            // belongs to the address only if it opens one
            let url = match[0];
            while (/[.,;:!?'"\]]$/.test(url) || (url.endsWith(")") && !url.includes("("))) url = url.slice(0, -1);
            element.append(line.slice(end, match.index));
            element.append(Object.assign(document.createElement("a"), { href: url, textContent: url, target: "_blank", rel: "noopener" }));
            end = match.index + url.length;
        }
        element.append(line.slice(end));
    });
}

// A model's metadata as a build reported it, which can depend on its parameters
function updateMetadata(m, metadata) {
    const changed = ["title", "description", "author", "license"].filter((key) => m[key] !== metadata[key]);
    if (!changed.length) return;
    for (const key of changed) m[key] = metadata[key];
    // Tab titles depend on each other, since a clash names the groups too
    for (const [other, tab] of tabs) tab.textContent = tabTitle(other);
    const option = [...$("model-menu").options].find((option) => option.value === m.name);
    if (option) option.textContent = modelTitle(m);
    if (m !== model) return;
    showHeader();
    showModelDescription();
}

// A model's own description above its settings, when there are several models with different ones
function showModelDescription() {
    let element = form.querySelector(".model-description");
    const description = models.length > 1 ? model.description : null;
    if (!description || description === catalog.description) {
        element?.remove();
        return;
    }
    if (!element) {
        element = Object.assign(document.createElement("p"), { className: "model-description" });
        form.prepend(element);
    }
    setRichText(element, description);
}

// With more models than fit as tabs, the page offers a menu instead, with a section for each group.
// Tests lower the limit to try the menu with fewer models.
const tabLimit = window.cadovaTabLimit ?? 5;

function setUpMenu() {
    const menu = $("model-menu");
    let section = null, sectionKey = null;
    for (const m of models) {
        const groups = m.groups ?? [];
        const key = groups.join("/");
        if (!groups.length) {
            section = null;
        } else if (key !== sectionKey) {
            section = Object.assign(document.createElement("optgroup"), { label: groups.map(humanize).join(" › ") });
            menu.append(section);
        }
        sectionKey = groups.length ? key : null;
        // The menu's sections show the groups, so its entries don't need to
        (section ?? menu).append(Object.assign(document.createElement("option"), { value: m.name, textContent: modelTitle(m) }));
    }
    menu.value = model.name;
    menu.addEventListener("change", () => select(models.find((m) => m.name === menu.value)));
    menu.hidden = false;
}

// A project's metadata applies to every model that doesn't override it, so a model whose title is the
// project's is named after itself instead
function modelTitle(m) {
    return m.title && m.title !== catalog.title ? m.title : humanize(m.name.split("/").pop());
}

// Tabs don't show groups, so a tab whose title another model shares names its groups too
function tabTitle(m) {
    const title = modelTitle(m);
    const clashes = models.some((other) => other !== m && modelTitle(other) === title);
    return clashes && m.groups?.length ? [...m.groups.map(humanize), title].join(" › ") : title;
}

function showForm() {
    form.replaceChildren();
    controls.clear();
    for (const [m, tab] of tabs) tab.setAttribute("aria-selected", m === model);
    $("model-menu").value = model.name;
    showModelDescription();
    showByline();
    fields.clear();
    for (const parameter of model.parameters) form.append(addField(parameter));
    form.append(settingsEnd);
    updateReset();
}

// The form's fields, by parameter key, kept while they're in use
const fields = new Map();
let fieldCount = 0;

function addField(parameter) {
    const element = field(parameter, fieldCount++);
    fields.set(parameter.key, element);
    return element;
}

// A parameter's description as a string to compare, with its keys in a fixed order, since the
// model's JSON doesn't keep one
function parameterSignature(parameter) {
    return JSON.stringify(parameter, (key, value) => value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : value);
}

// Takes the parameters a build used. If they differ from the ones on the form, the form changes to
// match, leaving the fields that stay where they are, so the control in use isn't disturbed.
function updateParameters(m, parameters) {
    for (const parameter of parameters) m.known.set(parameter.key, parameter);
    const sameOrder = parameters.length === m.parameters.length
        && parameters.every((parameter, index) => parameter.key === m.parameters[index].key);
    m.parameters = parameters;
    if (m !== model) return;
    if (sameOrder && parameters.every((parameter) => fields.get(parameter.key)?.dataset.parameter === parameterSignature(parameter))) return;

    const keys = new Set(parameters.map((parameter) => parameter.key));
    for (const [key, element] of fields) {
        if (keys.has(key)) continue;
        element.remove();
        fields.delete(key);
        controls.delete(key);
    }
    const description = form.querySelector(".model-description");
    let cursor = description ? description.nextSibling : form.firstChild;
    for (const parameter of parameters) {
        let element = fields.get(parameter.key);
        // A parameter can describe itself differently from one build to the next, such as with a range
        // that depends on another parameter's value. Its control is made again to match, unless it's in
        // use, in which case a later build updates it.
        if (element && element.dataset.parameter !== parameterSignature(parameter) && !element.contains(document.activeElement)) {
            const replacement = addField(parameter);
            element.replaceWith(replacement);
            if (element === cursor) cursor = replacement;
            element = replacement;
        }
        element ??= addField(parameter);
        if (element === cursor) cursor = cursor.nextSibling;
        else form.insertBefore(element, cursor);
    }
}

function select(next) {
    if (next === model) return;
    model = next;
    showForm();
    writeHash();
    const build = builds.get(model.name);
    if (build?.data && build.key === buildKey(model)) {
        try {
            display(build);
        } catch (error) {
            builds.delete(model.name);
            failed(error);
        }
    } else {
        downloadable = null;
        holdDownload();
        requestBuild();
    }
}

// The value a parameter gets: a changed value made to fit it (clamped to its range, or its default if
// it's not a value this parameter can take), or else its default
function valueFor(parameter) {
    const value = changed[parameter.key];
    if (value === undefined) return parameter.default;
    switch (parameter.type) {
        case "boolean":
            return typeof value === "boolean" ? value : parameter.default;
        case "choice":
            return parameter.options.some((option) => option.value === value) ? value : parameter.default;
        case "color":
            return typeof value === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : parameter.default;
        case "integer":
        case "number":
        case "angle": {
            if (typeof value !== "number" || Number.isNaN(value)) return parameter.default;
            let result = parameter.type === "integer" ? Math.round(value) : value;
            if (parameter.minimum !== undefined) result = Math.max(result, parameter.minimum);
            if (parameter.maximum !== undefined) result = Math.min(result, parameter.maximum);
            return result;
        }
        case "vector": {
            if (!Array.isArray(value) || value.length !== parameter.dimensions
                || value.some((component) => typeof component !== "number" || !Number.isFinite(component))) return parameter.default;
            return value.map((component, axis) => Math.min(
                Math.max(component, parameter.minimum?.[axis] ?? -Infinity), parameter.maximum?.[axis] ?? Infinity));
        }
        default: {
            const text = String(value);
            // A value from elsewhere, such as an older page, is cut to the limit without splitting a character
            return parameter.maxLength !== undefined ? [...text].slice(0, parameter.maxLength).join("") : text;
        }
    }
}

// Only changed values are sent; the model uses its defaults for the rest. So a parameter that starts
// being used, with its default value, doesn't call for another build.
function valuesFor(m) {
    return Object.fromEntries(Object.keys(changed).filter((key) => m.known.has(key)).sort()
        .map((key) => [key, valueFor(m.known.get(key))]));
}

function buildKey(m) {
    return JSON.stringify(valuesFor(m));
}

// A color input's value in the hexadecimal the model reads: "#rrggbb", or "#rrggbbaa" if it isn't
// opaque. Browsers with alpha in their color picker report CSS instead, such as
// "color(srgb 1 0.4 0 / 0.5)". Returns null for anything else.
function colorHex(value) {
    if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
    const match = value.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/);
    if (!match) return null;
    const [, red, green, blue, alpha, percent] = match;
    const opacity = alpha === undefined ? 1 : Number(alpha) / (percent ? 100 : 1);
    const components = [red, green, blue].map(Number).concat(opacity < 0.998 ? [opacity] : []);
    return "#" + components.map((component) =>
        Math.round(Math.min(Math.max(component, 0), 1) * 255).toString(16).padStart(2, "0")).join("");
}

function field(parameter, index) {
    const element = document.createElement("div");
    element.className = "field";
    element.dataset.parameter = parameterSignature(parameter);
    const id = `parameter-${index}`;
    const head = document.createElement("div");
    head.className = "field-head";
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = parameter.label;
    head.append(label);
    element.append(head);
    if (parameter.description) {
        const help = document.createElement("div");
        help.className = "help";
        help.textContent = parameter.description;
        element.append(help);
    }
    const control = document.createElement("div");
    control.className = "control";
    element.append(control);

    let setValue;
    switch (parameter.type) {
        case "boolean": {
            // A label around the checkbox, so a click anywhere on the switch toggles it
            const toggle = document.createElement("label");
            toggle.className = "toggle";
            const input = Object.assign(document.createElement("input"), { type: "checkbox", id });
            input.addEventListener("change", () => update(parameter.key, input.checked));
            toggle.append(input, document.createElement("span"));
            head.append(toggle);
            element.removeChild(control);
            setValue = (value) => { input.checked = value; };
            break;
        }
        case "color": {
            // A swatch by the label, which opens the browser's own color picker, with an alpha
            // component in browsers that offer one. In the others, a color chosen with it is opaque.
            const input = Object.assign(document.createElement("input"), { type: "color", id, className: "swatch" });
            input.setAttribute("alpha", "");
            const hasAlpha = "alpha" in input;
            input.addEventListener("input", () => {
                const value = colorHex(input.value);
                if (value) update(parameter.key, value);
            });
            head.append(input);
            element.removeChild(control);
            setValue = (value) => { input.value = hasAlpha ? value : value.slice(0, 7); };
            break;
        }
        case "choice": {
            if (parameter.options.length <= 4) {
                const group = document.createElement("div");
                group.className = "segmented";
                group.setAttribute("role", "group");
                group.setAttribute("aria-labelledby", `${id}-label`);
                label.id = `${id}-label`;
                label.removeAttribute("for");
                const buttons = parameter.options.map(({ value, label }) => {
                    const button = Object.assign(document.createElement("button"), { type: "button", textContent: label });
                    button.addEventListener("click", () => { setValue(value); update(parameter.key, value); });
                    group.append(button);
                    return [value, button];
                });
                control.append(group);
                setValue = (value) => {
                    for (const [option, button] of buttons) button.setAttribute("aria-pressed", option === value);
                };
            } else {
                const select = Object.assign(document.createElement("select"), { id });
                for (const { value, label } of parameter.options) select.append(new Option(label, value));
                select.addEventListener("change", () => update(parameter.key, select.value));
                control.append(select);
                setValue = (value) => { select.value = value; };
            }
            break;
        }
        case "integer":
        case "number":
        case "angle": {
            const step = parameter.step ?? (parameter.type === "integer" ? 1 : "any");
            const number = Object.assign(document.createElement("input"), { type: "number", id, step });
            if (parameter.minimum !== undefined) number.min = parameter.minimum;
            if (parameter.maximum !== undefined) number.max = parameter.maximum;
            let range;
            // A slider for a range, unless the range is a single value
            if (parameter.minimum !== undefined && parameter.maximum !== undefined && parameter.minimum < parameter.maximum) {
                range = Object.assign(document.createElement("input"), {
                    type: "range", min: parameter.minimum, max: parameter.maximum, step,
                });
                range.setAttribute("aria-label", parameter.label);
                range.addEventListener("input", () => {
                    number.value = range.value;
                    update(parameter.key, Number(range.value));
                });
                control.append(range);
            }
            number.addEventListener("change", () => {
                if (number.value === "" || !number.checkValidity()) {
                    number.value = valueFor(parameter);
                    return;
                }
                if (range) range.value = number.value;
                update(parameter.key, Number(number.value));
            });
            control.append(number);
            // Angles are always in degrees. Numbers show the unit their parameter gives, if any.
            const unit = parameter.type === "angle" ? "°" : parameter.unit;
            if (unit) control.append(Object.assign(document.createElement("span"), { className: "unit", textContent: unit }));
            setValue = (value) => { number.value = value; if (range) range.value = value; };
            break;
        }
        case "vector": {
            // A number field for each axis, in a row, each named inside its box. The value is an array,
            // which the model gets as its components separated by commas.
            const names = parameter.axisLabels ?? ["X", "Y", "Z"].slice(0, parameter.dimensions);
            const group = document.createElement("div");
            group.className = "vector";
            const inputs = names.map((name, axis) => {
                // A label around the field, so a click on the axis name focuses it
                const box = document.createElement("label");
                box.className = "axis";
                const input = Object.assign(document.createElement("input"), {
                    type: "number", step: parameter.step?.[axis] ?? "any",
                });
                if (axis === 0) input.id = id;
                if (parameter.minimum) input.min = parameter.minimum[axis];
                if (parameter.maximum) input.max = parameter.maximum[axis];
                input.setAttribute("aria-label", `${parameter.label} ${name}`);
                input.addEventListener("change", () => {
                    const current = valueFor(parameter);
                    if (input.value === "" || !input.checkValidity()) {
                        input.value = current[axis];
                        return;
                    }
                    update(parameter.key, current.map((component, index) => index === axis ? Number(input.value) : component));
                });
                box.append(Object.assign(document.createElement("span"), { textContent: name }), input);
                group.append(box);
                return input;
            });
            control.append(group);
            if (parameter.unit) control.append(Object.assign(document.createElement("span"), { className: "unit", textContent: parameter.unit }));
            setValue = (value) => inputs.forEach((input, axis) => { input.value = value[axis]; });
            break;
        }
        default: {
            const input = parameter.multiline
                ? Object.assign(document.createElement("textarea"), { id, rows: 3 })
                : Object.assign(document.createElement("input"), { type: "text", id });
            if (parameter.maxLength !== undefined) input.maxLength = parameter.maxLength;
            // Rebuild while typing, like a slider while it's dragged; requestBuild waits for a pause
            input.addEventListener("input", () => update(parameter.key, input.value));
            control.append(input);
            setValue = (value) => { input.value = value; };
        }
    }
    setValue(valueFor(parameter));
    controls.set(parameter.key, setValue);
    return element;
}

function update(key, value) {
    changed[key] = value;
    updateReset();
    requestBuild();
}

// Resetting is only offered once the model has values to reset, hidden ones included
const resetButton = $("reset");

// The end of the settings, with Reset and the licenses of what the customizer is built with, which
// the plugin writes next to the page. Their address has the customizer's version, like its other files.
const settingsEnd = $("settings-end");
$("licenses").search = new URL(import.meta.url).search;

function updateReset() {
    resetButton.hidden = !isReady || !Object.keys(changed).some((key) => model?.known.has(key));
}

// Resets every parameter the model has used, including ones it shares with other models
resetButton.addEventListener("click", () => {
    for (const key of model.known.keys()) delete changed[key];
    for (const parameter of model.parameters) controls.get(parameter.key)(parameter.default);
    updateReset();
    requestBuild();
});

// The model on screen is kept in the address, so a link can open the customizer on a given tab
function writeHash() {
    try {
        // A model in a group is named with its path, whose slashes read better left as they are
        const hash = `#${new URLSearchParams({ model: model.name })}`.replaceAll("%2F", "/");
        history.replaceState(null, "", model !== models[0] ? hash : location.pathname);
    } catch (error) {
        console.warn("Couldn't update the address:", error);
    }
}

function humanize(name) {
    const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

// MARK: Building

let isReady = false, loading = false, loadAttempt = 0;
let building = null; // the model and values of the build in progress
const builds = new Map(); // the last build of each model, with the values it was built with
// The model and values of the build on screen, while they match the controls, to download a file of
let downloadable = null, shownModel = null;
let exporting = false; // whether the file to download is being made
let buildTimer;

const builder = new ModelBuilder(import.meta.url, (data) => {
    if (data.type === "progress") {
        const megabytes = (bytes) => (bytes / 1e6).toFixed(0);
        $("overlay-text").textContent = data.total
            ? `Loading model… ${megabytes(data.received)} of ${megabytes(data.total)} MB`
            : `Loading model… ${megabytes(data.received)} MB`;
        if (data.total) $("progress-bar").style.width = `${(100 * data.received) / data.total}%`;
    } else if (data.type === "memory") {
        const megabytes = (bytes) => Math.round(bytes / 1e6).toLocaleString();
        console.info(`Memory: ${megabytes(data.memoryBytes)} MB, of which cache about ${megabytes(data.cacheBytes)} MB`);
    } else if (data.type === "compiling") {
        $("overlay-text").textContent = "Preparing model…";
        $("progress-bar").style.width = "100%";
    }
});

let cancelTimer;

// A rebuild shows that it's building only once it has taken long enough to notice, so that quick
// rebuilds, such as while dragging a slider, don't make the indicator flicker. Loading, and the
// first build, which have nothing on screen yet, show it straight away.
const progressDelay = 400;
let progressTimer;

// Download is disabled as soon as its file would no longer match the controls, but while a rebuild
// or the download itself hasn't yet taken long enough to notice, it keeps its usual look, like the
// building indicator. A failure disables it visibly at once.
let downloadTimer;

function holdDownload() {
    const button = $("download");
    if (!button.disabled) {
        button.classList.add("held");
        clearTimeout(downloadTimer);
        downloadTimer = setTimeout(() => button.classList.remove("held"), progressDelay);
    }
    button.disabled = true;
}

function disableDownload() {
    clearTimeout(downloadTimer);
    $("download").classList.remove("held");
    $("download").disabled = true;
}

function busy(active, text = "Building…") {
    clearTimeout(cancelTimer);
    clearTimeout(progressTimer);
    const showProgress = () => {
        $("build-progress").hidden = false;
        $("building").hidden = false;
    };
    $("build-progress").hidden = true;
    $("building").hidden = true;
    if (active) {
        if (shownModel) progressTimer = setTimeout(showProgress, progressDelay);
        else showProgress();
    }
    $("building").textContent = text;
    $("cancel").hidden = true;
    updateReset();
    form.setAttribute("aria-busy", active);
    if (active) {
        cancelTimer = setTimeout(() => { $("cancel").hidden = false; }, 3000);
        downloadable = null;
        holdDownload();
        hideError();
        $("build-time").textContent = text;
        if (!shownModel) {
            $("overlay").hidden = false;
            $("overlay-text").textContent = text;
            $("progress-bar").parentElement.hidden = text !== "Loading model…";
            $("progress-bar").style.width = "0%";
        }
    }
}

function failed(error) {
    builder.cancel();
    clearTimeout(buildTimer);
    busy(false);
    downloadable = null;
    disableDownload();
    $("build-time").textContent = error instanceof CancelledError ? "Cancelled" : "Failed";
    buildLog.report(error.log ?? []);
    showError(error.message, error.log ?? []);
    // The card takes the loading screen's place, until a retry brings it back
    if (!shownModel) $("overlay").hidden = true;
}

async function initialize() {
    const attempt = ++loadAttempt;
    loading = true;
    busy(true, "Loading model…");
    try {
        const result = await builder.load();
        if (attempt !== loadAttempt) return;
        setUp(result.catalog);
        isReady = true;
        loading = false;
        startBuild();
    } catch (error) {
        if (attempt !== loadAttempt) return;
        loading = false;
        failed(error);
    }
}

function requestBuild() {
    clearTimeout(buildTimer);
    // A download must match the current controls, including while a rebuild is debounced or queued.
    downloadable = null;
    holdDownload();
    buildTimer = setTimeout(startBuild, 120);
}

async function startBuild() {
    if (!isReady || loading || building || exporting) return;
    clearTimeout(buildTimer);
    const parameters = valuesFor(model);
    const attempt = { model, parameters, key: JSON.stringify(parameters) };
    building = attempt;
    busy(true);
    try {
        const result = await builder.build(attempt.model.name, parameters);
        if (building !== attempt) return;
        finishBuild(result, attempt);
    } catch (error) {
        if (building !== attempt) return;
        building = null;
        failed(error);
    }
}

function finishBuild(result, finished) {
    building = null;
    busy(false);
    const build = { ...result, key: finished.key, parameters: finished.parameters };
    builds.set(finished.model.name, build);
    // Keep the last preview while the latest parameters build. Never enable a download for stale
    // parameters, or report an obsolete build's error against the newly selected model.
    if (finished.model === model && finished.key === buildKey(model)) {
        if (!result.data) {
            const error = new Error(result.stackOverflow
                ? "The model exceeds this browser's worker stack limit. Try simpler settings or reduce its resolution."
                : result.exitCode === 0 ? "The model built to nothing. Try different settings."
                : "The model couldn't be built with these settings.");
            error.log = result.log;
            failed(error);
            return;
        }
        if (result.parameterList) updateParameters(finished.model, result.parameterList);
        if (result.metadata) updateMetadata(finished.model, result.metadata);
        try {
            display(build);
        } catch (error) {
            failed(error);
            return;
        }
    }
    if (builds.get(model.name)?.key !== buildKey(model)) startBuild();
}

$("cancel").addEventListener("click", () => {
    ++loadAttempt;
    loading = false;
    building = null;
    failed(new CancelledError(isReady ? "Build cancelled." : "Loading cancelled."));
});

$("retry").addEventListener("click", () => {
    if (isReady) startBuild();
    else initialize();
});

// Dismissing leaves the last preview, still without a download, until a setting changes
$("dismiss").addEventListener("click", hideError);

// Starts after the viewer has been initialized, so even an immediately answered request can display.
queueMicrotask(initialize);

function display({ fileName, data, log, exitCode, milliseconds, parameters }) {
    buildLog.report(log);
    if (data) {
        hideError();
        console.info(`Built in ${Math.round(milliseconds)} ms`);
        downloadable = { model, parameters };
        $("download").disabled = false;
        $("build-time").textContent = `Built in ${Math.round(milliseconds)} ms`;
        show(data, fileName, shownModel !== model);
        shownModel = model;
    } else {
        downloadable = null;
        disableDownload();
        showError(exitCode === 0 ? "The model built to nothing." : "The model couldn't be built with these settings.", log);
    }
}

// What the model wrote while building, a message per line, its own prints included. Everything goes to
// the browser's console after each build, for the model's author, and a failure shows it to the
// visitor too. Timestamps are left out, and only warnings and errors are labeled.
const buildLog = {
    parse(line) {
        const text = line.replace(/^\d{4}-\d{2}-\d{2}T\S+ /, "");
        const [, level, message] = text.match(/^(?:\S+ )?\[(DEBUG|INFO|WARNING|ERROR)\] (.*)$/s) ?? [null, null, text];
        if (level === "WARNING") return { level: "warning", text: `Warning: ${message}` };
        if (level === "ERROR") return { level: "error", text: `Error: ${message}` };
        if (text.startsWith("Crashed:")) return { level: "error", text };
        return { level: "log", text: message };
    },

    report(lines) {
        for (const { level, text } of lines.map((line) => this.parse(line))) console[level](text);
    },

    show(lines) {
        $("log").replaceChildren(...lines.map((line) =>
            Object.assign(document.createElement("div"), { textContent: this.parse(line).text })));
    },
};

// A failure shows over the model view, with what the model had to say about it
function showError(message, lines = []) {
    $("status").textContent = message;
    buildLog.show(lines);
    $("alert").hidden = false;
}

function hideError() {
    $("alert").hidden = true;
    $("status").textContent = "";
    $("log").replaceChildren();
}

// The media type of a downloaded model file, from its extension
function mediaType(fileName) {
    const types = { "3mf": "model/3mf", "stl": "model/stl", "svg": "image/svg+xml" };
    return types[fileName.split(".").pop().toLowerCase()] ?? "application/octet-stream";
}

// Builds show a preview, so the file itself is made when it's downloaded. The model is still running
// from building that preview, so its geometry is cached, and making the file is mostly encoding it.
// Builds wait until it's done.
$("download").addEventListener("click", async () => {
    if (!downloadable || exporting || building) return;
    const { model: target, parameters } = downloadable;
    exporting = true;
    holdDownload();
    $("download").textContent = "Preparing…";
    try {
        const result = await builder.export(target.name, parameters);
        if (!result.data) {
            const error = new Error("The model file couldn't be made.");
            error.log = result.log;
            throw error;
        }
        const url = URL.createObjectURL(new Blob([result.data], { type: mediaType(result.fileName) }));
        const link = Object.assign(document.createElement("a"), { href: url, download: result.fileName });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
        buildLog.report(error.log ?? []);
        showError(error.message, error.log ?? []);
    } finally {
        exporting = false;
        $("download").textContent = "Download Model";
        $("download").disabled = !downloadable;
        if (isReady && builds.get(model.name)?.key !== buildKey(model)) startBuild();
    }
});

// MARK: Layout

// On a short screen with the settings beside the model view, such as a phone on its side, Download and
// the credit move into the sidebar, so that the view keeps all its height. The query matches where the
// stylesheet keeps the columns.
const shortColumns = matchMedia("(max-height: 500px) and (min-width: 541px) and (orientation: landscape)");

function placeActions() {
    const actions = document.querySelector(".viewer-actions"), credit = document.querySelector(".credit");
    const main = document.querySelector("main");
    if (shortColumns.matches) {
        document.querySelector("aside").append(credit, actions);
    } else {
        main.append(actions);
        main.after(credit);
    }
}
shortColumns.addEventListener("change", placeActions);
placeActions();

// MARK: Viewer

// Without WebGL (turned off, or no usable GPU) there's no preview, but the form, builds and download
// still work
let show;
try {
    show = createViewer();
} catch (error) {
    console.warn("The 3D preview isn't available:", error);
    show = () => {
        $("overlay-text").textContent = "This browser can't show a 3D preview, but the model can still be downloaded.";
        $("progress-bar").parentElement.hidden = true;
    };
}

// The model's size, such as "112 × 84 × 40 mm", in the model's units, which are millimeters by
// convention. A 2D model, built as a very thin solid, only has its width and depth.
function sizeText(box) {
    const size = box.getSize(new THREE.Vector3());
    const dimensions = size.z < 0.01 ? [size.x, size.y] : [size.x, size.y, size.z];
    return `${dimensions.map((value) => String(Math.round(value * 10) / 10)).join(" × ")} mm`;
}

function createViewer() {
    THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
    const container = $("viewer");
    const renderer = new THREE.WebGLRenderer({ alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    const viewportRenderer = new ViewportRenderer(renderer);
    container.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue("--viewer").trim());
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10000);
    const controlsView = new ViewportControls(camera, renderer.domElement);

    setupLighting(scene, camera, renderer);

    const root = document.documentElement;
    const gridColor = getComputedStyle(root).getPropertyValue("--grid").trim();
    const grid = new ViewportGrid(gridColor);
    scene.add(grid);
    const origin = new OriginAxes();
    scene.add(origin);
    const axisIndicator = new AxisIndicator(container);

    function updateGridColor() {
        grid.material.uniforms.color.value.set(getComputedStyle(root).getPropertyValue("--grid").trim());
        scene.background.set(getComputedStyle(root).getPropertyValue("--viewer").trim());
    }
    // CSS updates the page automatically; the shader's color needs the same changes explicitly.
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", updateGridColor);
    new MutationObserver(updateGridColor).observe(root, {
        attributes: true, attributeFilter: ["data-theme", "style", "class"],
    });

    let current = null, currentBox = null, framed = false;

    function frame(box) {
        controlsView.reset();
        frameIsometric(camera, box, new THREE.Vector3());
    }

    // The buttons over the view zoom toward its center, and put the view back where it started
    const zoomStep = Math.log(1.5);
    function viewCenter() {
        const rect = renderer.domElement.getBoundingClientRect();
        return new THREE.Vector2(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
    $("zoom-in").addEventListener("click", () => controlsView.animateZoom(zoomStep, viewCenter()));
    $("zoom-out").addEventListener("click", () => controlsView.animateZoom(-zoomStep, viewCenter()));
    $("reset-view").addEventListener("click", () => { if (currentBox) frame(currentBox); });

    function resize() {
        const { clientWidth: width, clientHeight: height } = container;
        viewportRenderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
    }
    new ResizeObserver(resize).observe(container);
    resize();

    renderer.setAnimationLoop((time) => {
        controlsView.update(time);
        camera.updateMatrixWorld();
        grid.updateScale(camera, container.clientWidth, container.clientHeight);
        axisIndicator.update(camera);
        viewportRenderer.render(scene, camera);
    });

    // Frames the model the first time, and again when a different model is shown
    return (data, fileName, isNewModel) => {
        const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        // Parts without a color of their own get the page's model color
        const color = getComputedStyle(document.documentElement).getPropertyValue("--model").trim();
        const object = fileName.endsWith(".cadovapreview") ? readPreview(buffer, color) : read3MF(buffer, color);
        object.traverse((child) => {
            if (child.isMesh) child.geometry = toCreasedNormals(child.geometry, THREE.MathUtils.degToRad(30));
        });
        if (current) {
            scene.remove(current);
            current.traverse((child) => {
                child.geometry?.dispose();
                child.material?.dispose();
            });
        }
        current = object;
        scene.add(object);
        const box = new THREE.Box3().setFromObject(object);
        $("model-size").textContent = sizeText(box);
        $("model-size").hidden = box.isEmpty();
        controlsView.setModel(object, box);
        currentBox = box;
        $("view-controls").hidden = false;
        grid.updateBounds(box);
        origin.visible = !box.isEmpty();
        axisIndicator.show();
        $("overlay").hidden = true;
        if (!framed || isNewModel) { frame(box); framed = true; }
    };
}
