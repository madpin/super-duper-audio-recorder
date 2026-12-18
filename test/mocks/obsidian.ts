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

export function parseLinktext(linktext: string): { path: string } {
    return { path: linktext.split('#', 1)[0] };
}

export const Platform = { isDesktopApp: false, isMacOS: false, isWin: false, isMobile: false, isIosApp: false };
