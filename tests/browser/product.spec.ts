import {test,expect} from '@playwright/test';
test('source, preview, history and unsaved cancellation',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.locator('.cm-content').fill('# Native-source web test\n\n**Strong** text.\n');
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await expect(page.locator('article h1')).toHaveText('Native-source web test');
 await expect(page.locator('article strong')).toHaveText('Strong');
 await page.getByRole('button',{name:'Markdown',exact:true}).click();await page.locator('.cm-content').click();
 await page.keyboard.press('Control+End');await page.keyboard.type('more');
 await page.getByRole('button',{name:'Preview',exact:true}).click();await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.keyboard.press('Control+z');await expect(page.locator('.cm-content')).not.toContainText('more');
 await page.getByRole('button',{name:'New',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.locator('.cm-content')).toContainText('Native-source web test');
});
test('product document titles track empty, untitled and modified states',async({page})=>{
 await page.goto('/');
 await expect(page.getByRole('button',{name:'New document',exact:true})).toBeVisible();
 await expect(page).toHaveTitle('Markdown Editor — Markdown Editor');
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await expect(page).toHaveTitle('Untitled — Markdown Editor');
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.locator('.cm-content').fill('## Unsaved title');
 await expect(page).toHaveTitle('● Untitled — Markdown Editor');
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await expect(page).toHaveTitle('● Untitled — Markdown Editor');
});

test('untrusted source does not execute or fetch resources',async({page})=>{
 const unexpected:string[]=[];page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4174'))unexpected.push(r.url());});
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.locator('.cm-content').fill('# Safe\n\n<script>window.__bad=1</script>\n\n![tracking](https://untrusted.invalid/a.png)\n\n[execute](javascript:alert(1))\n');
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await expect(page.locator('article script,article iframe,article img')).toHaveCount(0);expect(unexpected).toEqual([]);
});
test('preferences persist after a normal page reload',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'More options'}).click();await page.getByRole('button',{name:'Preferences',exact:true}).click();
 await page.getByLabel('Appearance').selectOption('dark');await page.getByRole('button',{name:'Save preferences'}).click();
 await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
});

test('appearance modes are mutually exclusive and persist through reload',async({page})=>{
 await page.emulateMedia({colorScheme:'dark'});
 await page.goto('/');
 const background=()=>page.locator('body');
 await expect(page.locator('html')).toHaveAttribute('data-theme','system');
 await expect(background()).toHaveCSS('background-color','rgb(23, 32, 40)');
 const preference=async(mode:'light'|'dark'|'system')=>{
  await page.getByRole('button',{name:'More options'}).click();
  await page.getByRole('button',{name:'Preferences',exact:true}).click();
  await page.getByLabel('Appearance').selectOption(mode);
  await page.getByRole('button',{name:'Save preferences'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme',mode);
 };
 await preference('light');
 await expect(background()).toHaveCSS('background-color','rgb(255, 255, 255)');
 await page.reload();
 await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 await expect(background()).toHaveCSS('background-color','rgb(255, 255, 255)');
 await preference('dark');
 await expect(background()).toHaveCSS('background-color','rgb(23, 32, 40)');
 await page.emulateMedia({colorScheme:'light'});
 await expect(background()).toHaveCSS('background-color','rgb(23, 32, 40)');
 await preference('system');
 await expect(background()).toHaveCSS('background-color','rgb(255, 255, 255)');
 await page.emulateMedia({colorScheme:'dark'});
 await expect(background()).toHaveCSS('background-color','rgb(23, 32, 40)');
 await page.reload();
 await expect(page.locator('html')).toHaveAttribute('data-theme','system');
 await expect(background()).toHaveCSS('background-color','rgb(23, 32, 40)');
});
test('theme switching retains a dirty Markdown document and its undo history',async({page})=>{
 await page.goto('/');
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.locator('.cm-content').fill('# Theme test\n\nbody');
 const before=await page.locator('.cm-content').innerText();
 await page.getByRole('button',{name:'More options'}).click();
 await page.getByRole('button',{name:'Preferences',exact:true}).click();
 await page.getByLabel('Appearance').selectOption('dark');
 await page.getByRole('button',{name:'Save preferences'}).click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 // CodeMirror v6 generates scoped theme classes, not a stable cm-dark class.
 // Verify actual rendered style and retain document/undo assertions below.
 await expect(page.locator('.cm-editor')).toHaveCSS('background-color','rgb(23, 32, 40)');
 await expect(page.locator('.cm-editor')).toHaveCSS('color','rgb(225, 232, 238)');
 await expect(page.locator('.cm-content')).toContainText('Theme test');
 await expect(page.locator('.status-primary')).toContainText('Modified');
 await page.locator('.cm-content').click();
 await page.keyboard.press('Control+End');
 await page.keyboard.type(' again');
 await page.keyboard.press('Control+z');
 await expect(page.locator('.cm-content')).not.toContainText('again');
 await expect(page.locator('.cm-content')).toContainText(before.slice(0,12));
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await expect(page.locator('article h1')).toHaveText('Theme test');
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await expect(page.locator('.cm-editor')).toHaveCSS('background-color','rgb(23, 32, 40)');
});

test('Markdown syntax tokens remain readable in dark mode and system theme',async({page})=>{
 await page.emulateMedia({colorScheme:'dark'});
 await page.goto('/');
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.locator('.cm-content').fill([
  '# Readable heading',
  '',
  'Some **bold** text, a [link](https://example.org) and `inline code`.',
  '',
  '- [x] completed task',
  '',
  '```js',
  'const value = "example";',
  '```'
 ].join('\n'));
 await expect(page.locator('.cm-editor')).toHaveCSS('background-color','rgb(23, 32, 40)');
 // Computed colors matter: the old light-only highlighter emitted dark
 // blue/purple/green tokens against an equally dark editor background.
 const contrast=()=>page.locator('.cm-content').evaluate(content=>{
  const editor=content.closest('.cm-editor');
  if(!editor)throw Error('CodeMirror editor missing');
  const color=(value:string)=>{const m=value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
   if(!m)throw Error('Unexpected CSS color: '+value);
   return [Number(m[1]),Number(m[2]),Number(m[3])].map(n=>{
    const v=n/255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;
   });
  };
  const luminance=(v:number[])=>v[0]*0.2126+v[1]*0.7152+v[2]*0.0722;
  const bg=luminance(color(getComputedStyle(editor).backgroundColor));
  const nodes=Array.from(content.querySelectorAll('.cm-line span')).filter(el=>el.textContent?.trim());
  const ratios=nodes.map(el=>{const fg=luminance(color(getComputedStyle(el).color));
   return (Math.max(bg,fg)+0.05)/(Math.min(bg,fg)+0.05);
  });
  return {tokenCount:ratios.length,worst:Math.min(...ratios)};
 });
 await expect.poll(async()=>(await contrast()).tokenCount).toBeGreaterThan(4);
 const dark=await contrast();
 expect(dark.worst).toBeGreaterThanOrEqual(4.5);
 const syntaxColors=()=>page.locator('.cm-content .cm-line span').evaluateAll(
  nodes=>nodes.map(node=>getComputedStyle(node).color)
 );
 const darkColors=await syntaxColors();
 // Follow System must change both the editor surface and the syntax palette,
 // not just the outer document background or an undocumented CSS class.
 await page.emulateMedia({colorScheme:'light'});
 await expect(page.locator('.cm-editor')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect.poll(async()=>{
  const lightColors=await syntaxColors();
  return lightColors.some((color,i)=>color!==darkColors[i]);
 }).toBe(true);
 await page.emulateMedia({colorScheme:'dark'});
 await expect(page.locator('.cm-editor')).toHaveCSS('background-color','rgb(23, 32, 40)');
 await expect.poll(async()=> (await contrast()).worst).toBeGreaterThanOrEqual(4.5);
 await expect(page.locator('.cm-content')).toContainText('Readable heading');
});

test('PowerShell Preview uses a labeled code panel and copies only the source',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
   writeText:async(text:string)=>{(window as unknown as {__copiedMd?:string}).__copiedMd=text;}
  }});
 });
 await page.goto('/');
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 const tick=String.fromCharCode(96),fence=tick.repeat(3);
 const sample='$Repo = "C:\\Temp"\nGet-ChildItem -LiteralPath $Repo\n# no execution';
 const markdown='## Example\n\n'+fence+'powershell\n'+sample+'\n'+fence+'\n\nInline '+tick+'pwsh'+tick+'.';
 await page.locator('.cm-content').fill(markdown);
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 const panel=page.locator('.md-code-panel');
 await expect(panel).toHaveCount(1);
 await expect(panel.locator('.md-code-language')).toHaveText('PowerShell');
 await expect(panel.locator('.md-code-origin')).toHaveText('Markdown Editor');
 await expect(panel.locator('.md-ps-variable').first()).toHaveText('$Repo');
 await expect(panel.locator('.md-ps-command')).toHaveText('Get-ChildItem');
 await expect(panel.locator('.md-ps-parameter')).toHaveText('-LiteralPath');
 await expect(panel.locator('.md-ps-string')).toHaveText('"C:\\Temp"');
 await expect(panel.locator('.md-ps-comment')).toHaveText('# no execution');
 await expect(panel.locator('.md-code-header button')).toBeVisible();
 await panel.getByRole('button',{name:'Copy PowerShell code'}).click();
 await expect(panel.getByRole('button',{name:'Copy PowerShell code'})).toContainText('Copied');
 const copied=await page.evaluate(()=>(window as unknown as {__copiedMd?:string}).__copiedMd);
 expect(copied).toBe(sample);
 await expect(page.locator('.markdown-body p code')).toHaveText('pwsh');
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 // CodeMirror stores each logical line in a separate .cm-line. Playwright's
 // toContainText on .cm-content concatenates those DOM lines without LF;
 // reconstruct source from line text before asserting byte-equivalent content.
 await expect.poll(async()=>(await page.locator('.cm-content .cm-line').allTextContents()).join('\n')).toBe(markdown);
 await expect(page.locator('.status-primary')).toContainText('Modified');
});
test('unknown language code remains inert and is copied without decoration',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
   writeText:async(text:string)=>{(window as unknown as {__copiedMd?:string}).__copiedMd=text;}
  }});
 });
 await page.goto('/');
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 const fence=String.fromCharCode(96).repeat(3);
 const source='<script>window.__injected = true;</script>\nplain text';
 await page.locator('.cm-content').fill(fence+'unknown-language\n'+source+'\n'+fence);
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 const panel=page.locator('.md-code-panel');
 await expect(panel).toHaveCount(1);
 await expect(panel.locator('.md-ps-command,.md-ps-variable')).toHaveCount(0);
 await expect(page.locator('article script')).toHaveCount(0);
 await panel.getByRole('button',{name:'Copy unknown-language code'}).click();
 expect(await page.evaluate(()=>(window as unknown as {__copiedMd?:string}).__copiedMd)).toBe(source);
});
test('Copy reports clipboard refusal without falsely claiming success',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
   writeText:async()=>{throw Error('Blocked for acceptance fixture');}
  }});
  Object.defineProperty(document,'execCommand',{configurable:true,value:()=>false});
 });
 await page.goto('/');
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 const fence=String.fromCharCode(96).repeat(3);
 await page.locator('.cm-content').fill(fence+'ps1\nWrite-Host "Hello"\n'+fence);
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 const panel=page.locator('.md-code-panel');
 await panel.getByRole('button',{name:'Copy PowerShell code'}).click();
 await expect(panel.getByRole('button',{name:'Copy PowerShell code'})).toContainText('Copy unavailable');
 await expect(panel.locator('.md-code-error')).toContainText('Clipboard unavailable.');
});
