import { traditionalInterfaceText as uiTextTW } from '../localization/i18n.js';
import { pickProfileAvatar } from './profile-menu.js';
import type { CollectionApi } from '../../shared/collection.js';
import type { MediaRecord } from '../../shared/library.js';
import { likedSourceLabel, savedTrackLabel } from '../playlists/liked-tracks.js';

export interface ProfileLikedDeps {
  api: CollectionApi;
  records: MediaRecord[];
  displayName: (raw: string) => string;
  onPlayTrack: (item: MediaRecord, queue: MediaRecord[]) => void;
  onNotify: (message: string) => void;
}


const NAMES = { spotify: 'Spotify', youtube: 'YouTube Music' };
type Provider = keyof typeof NAMES;
type Result = {
  status: 'connected' | 'offline' | 'unconfigured' | 'pending' | 'error' | 'busy' | 'browser' | 'timeout';
  lists?: {id: string; name: string}[];
};
declare global {
  interface Window {
    streaming: {
      playSpotify(item: {id:string; title?:string; artist?:string; album?:string}): Promise<string>;
      setupGoogle(): Promise<void>;
      account(provider: Provider, action: 'status' | 'connect' | 'disconnect' | 'list' | 'open', id?: string): Promise<Result>;
    };
  }
}
const messages = {
  busy: '端口 3000 已被占用。请关闭使用它的应用，然后重试。',
  browser: '无法打开浏览器。请检查系统默认浏览器后重试。',
  timeout: '登录超时。请重试并在两分钟内完成登录。',
  connected: '已连接',
  offline: '请先连接账号',
  pending: '请在浏览器中完成登录',
  error: '操作失败，请重试或重新连接账号',
  unconfigured: '尚未配置登录，请查看 README'
};
export function mountProfileView(
  host: HTMLElement,
  likedDeps?: ProfileLikedDeps
) {
  host.classList.add('profile-page');

  const hero = document.createElement('header');
  hero.className = 'profile-hero';
  const portraitBtn = document.createElement('button');
  portraitBtn.type = 'button';
  portraitBtn.className = 'profile-portrait-button';
  portraitBtn.title = uiTextTW('点击更换头像');
  portraitBtn.setAttribute('aria-label', uiTextTW('点击更换头像'));
  const portrait = document.createElement('img');
  portrait.className = 'profile-portrait';
  portrait.src = localStorage.getItem('desktop-custom-avatar') || 'assets/elma.svg';
  portrait.alt = '';
  portraitBtn.append(portrait);
  portraitBtn.onclick = () => pickProfileAvatar();

  const identity = document.createElement('div');
  identity.className = 'profile-identity';
  const eyebrow = document.createElement('span');
  eyebrow.className = 'profile-eyebrow';
  eyebrow.textContent = 'YOUR LISTENING SPACE';
  const heading = document.createElement('h1');
  heading.textContent = uiTextTW('我的主页');
  const note = document.createElement('p');
  note.textContent = uiTextTW('收藏喜欢的声音，继续自己的故事。');
  identity.append(eyebrow, heading, note);
  hero.append(portraitBtn, identity);

  const lists = document.createElement('section');
  lists.className = 'profile-library';
  const title = document.createElement('h2');
  title.textContent = uiTextTW('我的歌单');
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'quiet';
  refresh.textContent = uiTextTW('刷新歌单');
  const sectionHead = document.createElement('div');
  sectionHead.className = 'profile-section-head';
  const titleWrap = document.createElement('div');
  const label = document.createElement('span');
  label.className = 'profile-eyebrow';
  label.textContent = 'YOUR COLLECTION';
  titleWrap.append(label, title);
  sectionHead.append(titleWrap, refresh);

  const tabs = document.createElement('div');
  tabs.className = 'profile-platform-tabs';
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', uiTextTW('歌单来源'));
  const content = document.createElement('div');
  content.className = 'profile-playlists';
  lists.append(sectionHead, tabs, content);

  const accounts = document.createElement('aside');
  accounts.className = 'profile-accounts';
  const accountHeading = document.createElement('div');
  accountHeading.className = 'profile-section-head';
  const accountTitle = document.createElement('h2');
  accountTitle.textContent = uiTextTW('连接的账号');

  accountHeading.append(accountTitle);
  accounts.append(accountHeading);
  const layout = document.createElement('div');
  layout.className = 'profile-layout';
  layout.append(lists, accounts);
  host.append(hero, layout);


  let platform: Provider | 'liked' = likedDeps?.api.likedTracks ? 'liked' : 'spotify';
  let generation = 0;
  const panels = new Map<Provider, (result: Result) => void>();
  const startSignIn = new Map<Provider, () => void>();
  const load = async (selected = false) => {
    const active = platform;
    const request = ++generation;
    for (const b of tabs.querySelectorAll<HTMLButtonElement>('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.platform === active));
    }
    if (active === 'liked') {
      if (!likedDeps?.api.likedTracks) {
        content.textContent = uiTextTW('暂时无法读取我喜欢。');
        return;
      }
      content.textContent = uiTextTW('正在读取我喜欢…');
      try {
        const saved = await likedDeps.api.likedTracks();
        if (!host.isConnected || request !== generation) return;
        const queue = saved.map(item => likedDeps.records.find(r => r.id === item.id) ?? item);
        const label = savedTrackLabel(queue);
        content.replaceChildren();
        if (!queue.length) {
          content.textContent = uiTextTW('还没有喜欢的歌曲。点击左下角播放栏歌名旁的爱心即可加入。');
          return;
        }
        for (const item of queue) {
          const row = document.createElement('div');
          row.className = 'source-row profile-liked-row';
          const labelEl = document.createElement('span');
          const display = label(item, item.kind === 'audio' ? likedDeps.displayName(item.name) : item.name);
          labelEl.title = display;
          labelEl.textContent = `${display} · ${likedSourceLabel(item.id)}`;
          const actions = document.createElement('div');
          actions.className = 'profile-liked-actions';
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'quiet';
          playBtn.textContent = '播放';
          playBtn.onclick = () => likedDeps.onPlayTrack(item, queue);
          const unlikeBtn = document.createElement('button');
          unlikeBtn.type = 'button';
          unlikeBtn.className = 'quiet profile-liked-unlike';
          unlikeBtn.textContent = '♥';
          unlikeBtn.title = uiTextTW('取消喜欢');
          unlikeBtn.setAttribute('aria-label', `${uiTextTW("取消喜欢 ")}${display}`);
          unlikeBtn.onclick = async () => {
            if (!likedDeps.api.setLikedTrack) return;
            unlikeBtn.disabled = true;
            try {
              await likedDeps.api.setLikedTrack(item, false);
              window.dispatchEvent(new Event('liked-tracks-changed'));
            } catch (error) {
              unlikeBtn.disabled = false;
              likedDeps.onNotify((error as Error).message);
            }
          };
          actions.append(playBtn, unlikeBtn);
          row.append(labelEl, actions);
          content.append(row);
        }
      } catch {
        if (host.isConnected && request === generation) {
          content.textContent = uiTextTW('读取我喜欢失败，请稍后重试。');
        }
      }
      return;
    }
    content.textContent = uiTextTW('正在读取歌单…');
    try {

      const result = await window.streaming.account(active, 'list');
      if (!content.isConnected || request !== generation) return;
      if (selected && result.status === 'offline') {
        startSignIn.get(active)?.();
        return;
      }
      if (result.status !== 'error') panels.get(active)?.(result);
      content.replaceChildren();
      if (!result.lists?.length) {
        content.textContent = uiTextTW(result.lists ? '没有可用的歌单' : messages[result.status]);
        return;
      }
      for (const list of result.lists) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'profile-playlist';
        const art = document.createElement('span');
        art.className = 'profile-playlist-art';
        art.textContent = '♫';
        const info = document.createElement('span');
        info.className = 'profile-playlist-info';
        const name = document.createElement('strong');
        name.textContent = list.name;
        const count = document.createElement('small');

        count.textContent = NAMES[active];
        info.append(name, count);
        const arrow = document.createElement('span');
        arrow.className = 'profile-playlist-arrow';
        arrow.textContent = '→';
        b.append(art, info, arrow);

        b.onclick = async () => {
          const opened = await window.streaming.account(active, 'open', list.id).catch(() => ({status:'error' as const}));
          if (opened.status !== 'connected') likedDeps?.onNotify(uiTextTW(messages[opened.status]));
        };
        content.append(b);
      }
    } catch {
      if (request === generation) content.textContent = uiTextTW(messages.error);
    }
  };

  if (likedDeps?.api.likedTracks) {
    const likedTab = document.createElement('button');
    likedTab.type = 'button';
    likedTab.dataset.platform = 'liked';
    likedTab.textContent = uiTextTW('♥ 我喜欢');
    likedTab.onclick = () => {
      platform = 'liked';
      void load();
    };
    tabs.append(likedTab);
  }

  for (const id of ['spotify', 'youtube'] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.platform = id;
    b.textContent = NAMES[id];
    b.onclick = () => {
      platform = id;
      void load(true);
    };
    tabs.append(b);

    const panel = document.createElement('section');
    panel.className = 'netease-account';
    const name = document.createElement('h3');
    name.textContent = NAMES[id];
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiet';
    panel.append(name, status, button);
    accounts.append(panel);
    let revision = 0;
    let working = false;
    const showSetup = () => {
      platform = id;
      generation++;
      content.replaceChildren();
      const instructions = document.createElement('p');
      instructions.textContent = uiTextTW('在 Google Cloud 启用 YouTube Data API v3，配置 OAuth 同意屏幕并添加测试用户。创建桌面应用 OAuth 客户端，下载 JSON 文件，选择文件后在浏览器中登录。');
      const cloud = document.createElement('button');
      cloud.type = 'button';
      cloud.className = 'quiet';
      cloud.textContent = 'Google Cloud ↗';
      cloud.onclick = async () => {
        try { await window.streaming.setupGoogle(); }
        catch { instructions.textContent = uiTextTW(messages.browser); }
      };
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'primary';
      choose.textContent = uiTextTW('选择 Google OAuth JSON');
      choose.onclick = () => {
        choose.disabled = true;
        void update('connect').finally(() => { choose.disabled = false; });
      };
      content.append(instructions, cloud, choose);
      choose.focus();
    };
    const begin = () => {
      if (working) return;
      if (id === 'youtube') showSetup();
      else void update('connect');
    };
    startSignIn.set(id, begin);
    const render = (result: Result) => {
      if (working) return;
      revision++;
      const connected = result.status === 'connected';
      status.textContent = uiTextTW(messages[result.status]);
      button.disabled = ['pending', 'unconfigured'].includes(result.status);
      button.textContent = uiTextTW(connected ? '断开连接' : '连接账号');
      button.onclick = connected ? () => void update('disconnect') : begin;
      if (result.status === 'pending') {
        const current = revision;
        setTimeout(() => {
          if (panel.isConnected && revision === current) void update('status');
        }, 1000);
      }
    };
    const update = async (action: 'status' | 'connect' | 'disconnect') => {
      if (working) return;
      working = action !== 'status';
      if (working) generation++;
      const current = ++revision;
      button.disabled = true;
      if (action === 'connect') {
        status.textContent = uiTextTW(messages.pending);
        if (id === 'spotify' && platform === id) content.textContent = status.textContent;
      }
      try {
        const result = await window.streaming.account(id, action);
        if (revision !== current || !panel.isConnected) return;
        working = false;
        render(result);
        if (action === 'connect' && result.status !== 'connected') {
          if (platform === id && id === 'spotify') content.textContent = uiTextTW(messages[result.status]);
          return;
        }
        if (action === 'connect') platform = id;
        if (action !== 'status' && platform === id) void load();
      } catch {
        working = false;
        if (current !== revision) return;
        render({status:'error'});
        if (platform === id && id === 'spotify') content.textContent = uiTextTW(messages.error);
      }
    };
    panels.set(id, render);
    void update('status');
  }

  const onLikedChanged = () => {
    if (!host.isConnected) {
      window.removeEventListener('liked-tracks-changed', onLikedChanged);
      return;
    }
    if (platform === 'liked') void load();
  };
  window.addEventListener('liked-tracks-changed', onLikedChanged);

  refresh.onclick = () => void load();
  void load();
}
