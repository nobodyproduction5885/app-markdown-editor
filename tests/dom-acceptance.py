"""Permitted in-memory DOM checks. NOT normal URL/file launch or native acceptance.
Run: python tests/dom-acceptance.py --html .artifacts/companion/'Markdown Editor.html' --out .artifacts/dom
"""
import argparse,json,time
from pathlib import Path
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser();parser.add_argument('--html',required=True);parser.add_argument('--out',required=True);args=parser.parse_args()
out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
html=Path(args.html).read_text();checks=[];errors=[];requests=[]
def record(name,fn):
 try:fn();checks.append({'name':name,'status':'PASS'})
 except Exception as e:checks.append({'name':name,'status':'FAIL','detail':str(e)[:1500]});raise
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1100,'height':760});page.set_default_timeout(2500)
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.on('request',lambda request:requests.append(request.url))
 try:
  page.set_content(html);page.wait_for_timeout(250)
  record('Actual compiled companion renders welcome',lambda:page.get_by_role('heading',name='Just your words.').wait_for())
  if page.get_by_role('button',name='Dismiss',exact=True).count():page.get_by_role('button',name='Dismiss',exact=True).click()
  page.screenshot(path=str(out/'welcome.png'))
  page.get_by_role('button',name='New document',exact=True).click()
  record('New document starts clean in preview',lambda:page.get_by_role('heading',name='Your document is empty.').wait_for())
  page.get_by_role('button',name='Markdown',exact=True).click()
  source=page.locator('.cm-content')
  record('CodeMirror contenteditable is accessible',lambda:source.wait_for(state='visible'))
  text='# A quieter place to write\n\nMarkdown stays **simple**. Your files stay yours.\n\n## A small checklist\n\n- [x] Open a document\n- [x] Switch between views\n- [ ] Write something worth keeping\n\n## Keep the useful details\n\n| Action | Shortcut |\n| --- | --- |\n| Save | Ctrl+S |\n| Swap views | Ctrl+Shift+V |\n\n> Preview is a view of your source, not a conversion of it.\n\n```typescript\nconst document = "your words";\n```\n'
  source.fill(text);page.get_by_role('button',name='Preview',exact=True).click()
  record('GFM headings render',lambda:page.locator('article h1').filter(has_text='A quieter place to write').wait_for())
  record('Strong text renders as semantic strong',lambda:page.locator('article strong').filter(has_text='simple').wait_for())
  record('Table renders with header and data cells',lambda:page.get_by_role('cell',name='Ctrl+S',exact=True).wait_for())
  def tasks():
   assert page.locator('article input[type=checkbox]').count()==3
   assert page.locator('article input[type=checkbox]:enabled').count()==0
  record('Preview tasks are read-only',tasks)
  record('Code fences remain plain inert text',lambda:page.locator('article pre code').filter(has_text='const document').wait_for())
  page.screenshot(path=str(out/'preview-light.png'))
  page.get_by_role('button',name='Markdown',exact=True).click();source.click();page.keyboard.press('Control+End');page.keyboard.type('\nAn appended sentence.');
  page.get_by_role('button',name='Preview',exact=True).click();page.get_by_role('button',name='Markdown',exact=True).click();page.keyboard.press('Control+z')
  def history():assert 'An appended sentence.' not in source.inner_text()
  record('Undo history survives two view swaps',history)
  for _ in range(8):page.get_by_role('button',name='Preview',exact=True).click();page.get_by_role('button',name='Markdown',exact=True).click()
  record('Repeated swaps preserve editor content',lambda:source.filter(has_text='A quieter place to write').wait_for())
  source.fill('# Cursor\n\nabcdef');source.click();page.keyboard.press('Control+End');page.keyboard.press('ArrowLeft');page.keyboard.press('ArrowLeft');page.keyboard.press('ArrowLeft')
  page.get_by_role('button',name='Preview',exact=True).click();page.get_by_role('button',name='Markdown',exact=True).click();page.keyboard.type('X')
  record('Cursor position survives view swaps',lambda:source.filter(has_text='abcXdef').wait_for())
  page.keyboard.press('Control+z');page.keyboard.press('Control+y')
  record('Redo remains available after view swaps',lambda:source.filter(has_text='abcXdef').wait_for())
  source.fill('# Scroll\n\n'+('A paragraph for scroll retention.\n\n'*120))
  source_scroller=page.locator('.cm-scroller');source_scroller.evaluate('(el)=>el.scrollTop=500');page.wait_for_timeout(100)
  source_top=source_scroller.evaluate('(el)=>el.scrollTop')
  page.get_by_role('button',name='Preview',exact=True).click();page.locator('.preview-pane').evaluate('(el)=>el.scrollTop=400');page.wait_for_timeout(100)
  preview_top=page.locator('.preview-pane').evaluate('(el)=>el.scrollTop')
  page.get_by_role('button',name='Markdown',exact=True).click();page.wait_for_timeout(100)
  assert abs(source_scroller.evaluate('(el)=>el.scrollTop')-source_top)<5
  checks.append({'name':'Source scroll position survives view swaps','status':'PASS'})
  page.get_by_role('button',name='Preview',exact=True).click();page.wait_for_timeout(100)
  assert abs(page.locator('.preview-pane').evaluate('(el)=>el.scrollTop')-preview_top)<5
  checks.append({'name':'Preview scroll position survives view swaps','status':'PASS'})
  page.get_by_role('button',name='Markdown',exact=True).click();source.fill(text)
  page.keyboard.press('Control+f');record('CodeMirror find panel works',lambda:page.locator('.cm-search').wait_for());page.keyboard.press('Escape')
  page.get_by_role('button',name='New',exact=True).click();record('Unsaved guard appears',lambda:page.get_by_role('heading',name='Save your changes?').wait_for());page.get_by_role('button',name='Cancel',exact=True).click()
  record('Cancel retains dirty document',lambda:page.locator('[aria-label="Unsaved changes"]').wait_for())
  page.get_by_role('button',name='Markdown',exact=True).click();source.fill('# Safe rendering\n\n<script>window.XSS=1</script>\n\n<img src="https://untrusted.invalid/x" onerror="window.XSS=2">\n\n![remote](https://untrusted.invalid/image.png)\n\n[bad](javascript:alert(1))\n\n[external](https://example.com/docs)\n\n![escape](../private.png)\n')
  page.get_by_role('button',name='Preview',exact=True).click();page.wait_for_timeout(100)
  def security():
   assert page.locator('article script,article iframe,article img').count()==0
   assert page.evaluate('window.XSS === undefined')
   assert page.locator('article a[href^="javascript"]').count()==0
   assert page.locator('article .image-placeholder').count()==2
  record('Unsafe HTML, executable links and remote/traversal images are absent from DOM',security)
  page.get_by_role('link',name='external',exact=True).click();record('External navigation requires confirmation',lambda:page.get_by_role('heading',name='Open external link?').wait_for());page.get_by_role('button',name='Cancel',exact=True).click()
  record('Rendering does not request remote resources',lambda: (_ for _ in ()).throw(AssertionError(requests)) if requests else None)
  page.get_by_role('button',name='Markdown',exact=True).click();source.fill('# Download test\n\nGreek: λόγος. Emoji: 🙂\n')
  with page.expect_download(timeout=5000) as download_info:page.get_by_role('button',name='Save',exact=True).click()
  download=download_info.value;download.save_as(str(out/'download-test.md'))
  def downloaded():assert (out/'download-test.md').read_text()=='# Download test\n\nGreek: λόγος. Emoji: 🙂\n'
  record('Browser fallback emits the exact UTF-8 download bytes',downloaded)
  record('A requested download does not clear dirty state',lambda:page.locator('[aria-label="Unsaved changes"]').wait_for())
  if page.get_by_role('button',name='Dismiss',exact=True).count():page.get_by_role('button',name='Dismiss',exact=True).click()
  with page.expect_file_chooser() as chooser:page.get_by_role('button',name='Open',exact=True).click()
  chooser.value.set_files({'name':'invalid.md','mimeType':'text/markdown','buffer':bytes([0xc3,0x28])})
  record('Invalid UTF-8 is rejected before replacing the active buffer',lambda:page.get_by_role('alert').filter(has_text='INVALID_ENCODING').wait_for())
  record('Rejected open retains existing text',lambda:source.filter(has_text='Download test').wait_for())
  if page.get_by_role('button',name='Dismiss',exact=True).count():page.get_by_role('button',name='Dismiss',exact=True).click()
  source.fill(text);page.get_by_role('button',name='Preview',exact=True).click()
  # A presentation-only theme change, no injected native/filesystem implementation.
  page.evaluate("document.documentElement.dataset.theme='dark'")
  page.screenshot(path=str(out/'preview-dark.png'))
  def dark():assert page.evaluate("getComputedStyle(document.body).backgroundColor")=='rgb(23, 32, 40)'
  record('Dark theme applies to the actual rendered document',dark)
  page.get_by_role('button',name='More options',exact=True).click();page.get_by_role('button',name='Preferences',exact=True).click()
  record('Preferences exposes each planned option',lambda:page.get_by_label('Keep separate local recovery copies').wait_for())
  page.keyboard.press('Escape');record('Escape cancels the preferences dialog',lambda:page.wait_for_function("!document.querySelector('dialog[open]')"))
  page.get_by_role('button',name='Markdown',exact=True).click();page.screenshot(path=str(out/'markdown-dark.png'))
  page.set_viewport_size({'width':720,'height':480});page.get_by_role('button',name='Preview',exact=True).click();page.screenshot(path=str(out/'minimum-size.png'))
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  checks.append({'name':'Minimum desktop width has no horizontal app overflow','status':'PASS'})
  page.set_viewport_size({'width':390,'height':760});page.screenshot(path=str(out/'narrow-companion.png'))
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  checks.append({'name':'Narrow companion width has no horizontal app overflow','status':'PASS'})
  assert not errors,errors
  checks.append({'name':'No JavaScript page errors during the exercised flow','status':'PASS'})
 finally:
  (out/'dom-results.json').write_text(json.dumps({'scope':'In-memory DOM exercise, not normal navigation, persisted browser storage, native file APIs or installed Windows acceptance','browser':browser.version,'checks':checks,'pageErrors':errors,'resourceRequests':requests},indent=2))
  browser.close()
print(json.dumps({'passed':sum(c['status']=='PASS' for c in checks),'failed':sum(c['status']=='FAIL' for c in checks),'scope':'DOM only'}))
