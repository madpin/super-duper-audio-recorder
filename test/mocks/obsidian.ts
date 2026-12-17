export class Plugin {
    async loadData(): Promise<unknown> {
        return null;
    }
}

export class Modal {}
export class PluginSettingTab {}
export class MarkdownView {}
export class Notice {}
export class Setting {}
export class TFile {}
export class TFolder {}

export function setIcon(): void {}

export function normalizePath(path: string): string {
    return path;
}
