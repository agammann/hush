import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

export function validate(recipe) {
  if (!recipe || typeof recipe.name !== 'string' || !Array.isArray(recipe.steps) || !recipe.steps.length) throw Error('Recipe needs a name and nonempty steps');
  const assertions = ['expectText','expectValue'];
  const supported = ['goto','fill','click',...assertions,'offline','reload','restart','export','import','screenshot','serviceWorkerReady','switchBuild'];
  for (const [i, s] of recipe.steps.entries()) {
    if (!supported.includes(s.action)) throw Error(`Step ${i+1}: unsupported action ${s.action}`);
    if (['fill','click',...assertions,'export','import'].includes(s.action) && typeof s.selector !== 'string') throw Error(`Step ${i+1}: selector required`);
    if (['fill',...assertions].includes(s.action) && typeof s.value !== 'string') throw Error(`Step ${i+1}: value required`);
    if (assertions.includes(s.action) && s.description !== undefined && typeof s.description !== 'string') throw Error(`Step ${i+1}: description must be a string`);
    if (s.action === 'switchBuild' && !/^https?:\/\//.test(s.url ?? '')) throw Error(`Step ${i+1}: switchBuild http(s) URL required`);
    if (s.action === 'goto' && !/^https?:\/\//.test(s.url ?? '')) throw Error(`Step ${i+1}: http(s) URL required`);
    if (s.action === 'offline' && typeof s.value !== 'boolean') throw Error(`Step ${i+1}: boolean value required`);
  }
}
const defaultOutput = 'hush-evidence';

export function reportSummary(report, output) {
  const lines = [];
  for (const step of report.steps) {
    const where = step.index ? `step ${step.index} (${step.action})` : step.action;
    if (step.status === 'environment-blocked') lines.push('Environment blocked at ' + where);
    if (step.status === 'failed') lines.push((step.index ? 'Journey failed at ' : 'Failure during ') + where);
  }
  // Keep local parent paths and raw browser diagnostics out of the console.
  const file = path.relative(process.cwd(), path.resolve(output || defaultOutput, 'report.html'));
  const display = file.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  return [...lines, 'Report: ' + display].join('\n');
}

export function html(report) {
  const esc = x => String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  return `<!doctype html><meta charset="utf-8"><title>Hush evidence</title><style>body{font:16px system-ui;max-width:850px;margin:3rem auto;padding:0 1rem;color:#17223b}li{padding:.65rem;border-bottom:1px solid #ddd}li[data-status="environment-blocked"]{border-left:4px solid #976300;background:#fff5d7}li[data-status="failed"]{border-left:4px solid #b52837;background:#ffecef}code{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>${esc(report.name)}</h1><p>Chromium · ${esc(report.status)} · ${esc(report.started)}</p><ol>${report.steps.map(s=>`<li data-status="${esc(s.status)}"><b>${esc(s.status)}</b> ${esc(s.action)}${s.description ? ' — ' + esc(s.description) : ''} <code>${esc(s.detail || '')}</code></li>`).join('')}</ol><p>Evidence may contain application data. Review before sharing.</p>`;
}
export function classifyError(stage, error, action) {
  const message = String(error?.message ?? error);
  const launching = stage === 'setup' || (stage === 'journey' && ['restart','import'].includes(action));
  if (launching && /^(?:browserType\.launchPersistentContext: )?Executable doesn't exist at .+/.test(message)) return 'environment-blocked';
  if (stage === 'setup' && /\bspawn\b[^\n]*\bEPERM\b/.test(message)) return 'environment-blocked';
  if (stage === 'journey' && ['goto','reload','restart','import'].includes(action) && /\bnet::ERR_NETWORK_ACCESS_DENIED\b/.test(message)) return 'environment-blocked';
  return 'failed';
}

function hasValue({selector, value}) {
  const element = document.querySelector(selector);
  return element?.matches('input, textarea, select') && element.value === value;
}

// Runs in the page on each poll. A visible box can still contain transparent
// text, and a display:contents wrapper has no box of its own.
function hasVisibleText({selector, value}) {
  const element = document.querySelector(selector);
  if (!element) return false;
  const style = getComputedStyle(element);
  if (style.display !== 'contents' && !element.checkVisibility({visibilityProperty:true, opacityProperty:true})) return false;

  function hidden(node, style) {
    if (style.display === 'none' || style.opacity === '0' || style.contentVisibility === 'hidden') return true;
    if (style.display === 'contents' || style.overflow === 'visible') return false;
    const box = node.getBoundingClientRect();
    return !box.width || !box.height;
  }
  for (let parent = element; parent; parent = parent.parentElement) {
    if (hidden(parent, getComputedStyle(parent))) return false;
  }

  // Use the browser's rendered text for intact subtrees.
  function collect(node, style) {
    const textHidden = style.visibility !== 'visible' || style.fontSize === '0px' ||
      /^rgba\(.*, 0\)$/.test(style.webkitTextFillColor);
    // Chromium includes every option in innerText even for a closed dropdown.
    if (node instanceof HTMLSelectElement && !node.multiple && node.size <= 1) {
      const option = node.selectedOptions[0];
      return textHidden || !option ? '' : option.label || option.text;
    }
    const parts = [];
    let filtered = false;
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (textHidden) {
          filtered = true;
          continue;
        }
        parts.push(style.whiteSpaceCollapse === 'collapse' ? child.data.replace(/[ \t\r\n]+/g, ' ') : child.data);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const childStyle = getComputedStyle(child);
        if (childStyle.display === 'none') continue;
        const text = hidden(child, childStyle) ? '' : collect(child, childStyle);
        if (text !== null) filtered = true;
        const block = !['inline', 'inline-block', 'contents'].includes(childStyle.display);
        if (block || child.tagName === 'BR') parts.push('\n');
        parts.push(text ?? child.innerText ?? '');
        if (block) parts.push('\n');
      }
    }
    if (!filtered) return null;
    const text = parts.join('');
    return style.whiteSpaceCollapse === 'collapse' ? text.replace(/ +/g, ' ') : text;
  }
  return (collect(element, style) ?? element.innerText).includes(value);
}

export async function run(recipe, options = {}) {
  validate(recipe);
  const out = path.resolve(options.output || defaultOutput);
  // Reserve the entire evidence namespace before creating any evidence.
  // mkdir without recursive is atomic and fails if any file or directory exists.
  await mkdir(out);
  const report = {name:recipe.name, started:new Date().toISOString(), browser:'chromium', status:'passed', steps:[]};
  let context, page, backup, profile, offline = false;
  const profiles = [];
  const cleanupFailure = (detail, error) => {
    report.status = 'failed';
    report.steps.push({action:'cleanup', status:'failed', detail:`${detail}: ${error.message}`});
  };
  let stage = 'setup';
  try {
    profile = await mkdtemp(path.join(os.tmpdir(),'hush-profile-'));
    profiles.push(profile);
    const chromium = options.chromium ?? require('playwright').chromium;
    const launch = async () => { context = await chromium.launchPersistentContext(profile,{headless:true}); page = context.pages()[0] || await context.newPage(); page.on('console', msg => logs.push(`console ${msg.type()}: ${msg.text()}`)); page.on('pageerror', err => logs.push(`pageerror: ${err.message}`)); await context.setOffline(offline); };
    const logs=[];
    try {
      await launch();
      stage = 'journey';
      for (const [i, step] of recipe.steps.entries()) {
        const entry={index:i+1,action:step.action,status:'passed'}; report.steps.push(entry);
        try {
          switch(step.action) {
            case 'goto': await page.goto(step.url,{waitUntil:'load',timeout:10000}); break;
            case 'fill': await page.locator(step.selector).fill(step.value,{timeout:5000}); break;
            case 'click': await page.locator(step.selector).click({timeout:5000}); break;
            case 'expectText':
            case 'expectValue': {
              const isValue = step.action === 'expectValue';
              entry.description = step.description?.trim() || (isValue
                ? 'Check that the control has the expected value'
                : 'Check that the expected text is visible');
              try {
                await page.waitForFunction(isValue ? hasValue : hasVisibleText, {selector:step.selector, value:step.value}, {timeout:5000});
              } catch (error) {
                // Only in-process recipes can opt in. Preserve the assertion if readback fails.
                const timedOut = error instanceof require('playwright').errors.TimeoutError;
                if (typeof step.readTimeoutEvidence === 'function' && timedOut) {
                  try { entry.timeoutEvidence = await step.readTimeoutEvidence(page, step); } catch {}
                }
                // Browser errors can repeat a selector or page content.
                const subject = isValue ? 'value' : 'text';
                throw Error(timedOut ? `Timed out waiting for the expected ${subject}.` : `Could not check the expected ${subject}.`);
              }
              break;
            }
            case 'switchBuild': { const current=new URL(page.url()); const target=new URL(step.url); if (current.origin !== target.origin) throw Error('Build switch endpoint must have the current origin'); const response=await context.request.post(step.url); if (!response.ok()) throw Error(`Build switch returned HTTP ${response.status()}`); break; }
            case 'offline': offline=step.value; await context.setOffline(offline); break;
            case 'serviceWorkerReady': await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, {timeout:10000}); break;
            case 'reload': await page.reload({waitUntil:'load',timeout:10000}); break;
            case 'restart': { const url=page.url(); await context.close(); await launch(); await page.goto(url,{waitUntil:'load',timeout:10000}); break; }
            case 'export': { const [download]=await Promise.all([page.waitForEvent('download',{timeout:5000}),page.locator(step.selector).click()]); backup=path.join(out,'backup.bin'); await download.saveAs(backup); break; }
            case 'import': { const input=step.fixture ? path.resolve(step.fixture) : backup; if (!input) throw Error('No export in this run'); const url=page.url(); await context.close(); profile=await mkdtemp(path.join(os.tmpdir(),'hush-profile-')); profiles.push(profile); await launch(); await page.goto(url,{waitUntil:'load',timeout:10000}); await page.locator(step.selector).setInputFiles(input); break; }
            case 'screenshot': await page.screenshot({path:path.join(out,`step-${i+1}.png`)}); break;
          }
        } catch(e) { entry.status=classifyError('journey',e,step.action); entry.detail=e.message; report.status=entry.status; try { await page.screenshot({path:path.join(out,`failure-${i+1}.png`)}); } catch {} break; }
      }
    } finally { try { await writeFile(path.join(out,'browser.log'),logs.join('\n')); } catch (e) { report.status='failed'; report.steps.push({action:'evidence',status:'failed',detail:`Cannot write browser.log: ${e.message}`}); } }
  } catch(e) { const status=classifyError(stage,e); if (report.status !== 'failed') report.status=status; report.steps.push({action:stage,status,detail:e.message}); }
  finally {
    if (context) {
      try { await context.close(); }
      catch (error) { cleanupFailure('Cannot close browser context', error); }
    }
    for (const dir of profiles) {
      try { await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100}); }
      catch (error) { cleanupFailure('Cannot remove temporary browser profile', error); }
    }
  }
  await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)); await writeFile(path.join(out,'report.html'),html(report));
  return report;
}
