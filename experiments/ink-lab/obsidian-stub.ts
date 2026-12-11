export const Platform = { isMobileApp: true, isIosApp: true, isDesktopApp: false };
export const normalizePath = (s: string) => s.replace(/^\/+/, '');
export class Notice { constructor(message: string) { console.log(message); const root = window as any; (root.__notices ??= []).push(message); } }
function element(tag = 'div', parent?: HTMLElement, options: any = {}): any {
  const el: any = document.createElement(tag); if (parent) parent.append(el);
  if (options.text) el.textContent = options.text;
  for (const [k,v] of Object.entries(options.attr ?? {})) el.setAttribute(k,v);
  el.setText = (text: string) => { el.textContent = text; };
  el.empty = () => el.replaceChildren();
  el.createEl = (tag: string, options: any) => element(tag,el,options);
  return el;
}
export class Modal {
  modalEl = element(); titleEl = element('h2',this.modalEl); contentEl = element('div',this.modalEl);
  shouldRestoreSelection = true;
  constructor(public app: any) { this.modalEl.className = 'test-modal'; }
  onOpen() {} onClose() {}
  open() {
    // Obsidian Modal.open overwrites its undocumented `selection` field before onOpen.
    // Keep that field out of the stub's public type, as it is absent from obsidian.d.ts.
    // Plugin subclasses must not store their own export data under this runtime name.
    Object.assign(this, { selection: this.shouldRestoreSelection ? {
      win: window, range: null, focusEl: document.activeElement, focusVisible: false,
    } : null });
    document.body.append(this.modalEl); this.onOpen();
  }
  close() { this.onClose(); this.modalEl.remove(); }
}
export class Setting {
  el: any;
  constructor(parent: HTMLElement) { this.el = element('div',parent); }
  setName(name: string) { element('label',this.el,{text:name});return this; }
  addButton(fn: (button: any) => void) { const el = element('button',this.el) as HTMLButtonElement;const button = { setButtonText(s:string){el.textContent=s;return button;}, setCta(){return button;},setDisabled(disabled:boolean){el.disabled=disabled;return button;},onClick(cb:()=>void){el.onclick=cb;return button;} }; fn(button); return this; }
  addText(fn:(text:any)=>void){const el=element('input',this.el) as HTMLInputElement;const tx={inputEl:el,setValue(s:string){el.value=s;return tx;},setPlaceholder(s:string){el.placeholder=s;return tx;},onChange(cb:(s:string)=>void){el.oninput=()=>cb(el.value);return tx;}};fn(tx);return this;}
}
