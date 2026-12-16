// ==UserScript==
// @name         B站广告过滤（首页 + 视频页）
// @namespace    local.bili.adfilter
// @version      1.7.0
// @description  清理 B 站广告：首页隐藏信息流广告卡与顶部大轮播并统一网格；视频页隐藏下方长条广告、右上小卡广告、右侧栏底部横幅、推荐列表里的社区推广卡。全部用隐藏而非删除，避免破坏 Vue 结构留下幽灵格子。
// @author       local
// @match        https://www.bilibili.com/*
// @match        https://www.bilibili.com
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    // 首页信息流容器
    feedSelector: 'main > .feed2 > .recommended-container_floor-aside > .container',
    throttleMs: 200,
    maxPasses: 6,
    debug: true,
    // 是否隐藏首页顶部大轮播（用户要求：首页只留正常视频格）
    hideCarousel: true,
    // 是否处理视频页广告
    cleanVideoPage: true,
  };

  const PREFIX = '[bili-ad-filter]';
  const log = (...a) => { if (CONFIG.debug) console.log(PREFIX, ...a); };

  // ============================================================
  // 样式层
  // ============================================================
  const STYLE_ID = 'bili-ad-filter-style';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;

    const parts = [];

    // ---------- 首页 ----------
    if (CONFIG.feedSelector) {
      parts.push(`
      /* 首页：统一网格行高，消除参差
         行高不写死 —— 封面高度 = 列宽 × 0.5625，窗口变窄时封面也变矮，
         写死会在窄窗留下大片空白。这里用 CSS 变量，由 JS 按实测封面高度计算。 */
      ${CONFIG.feedSelector} {
        grid-auto-rows: var(--bili-row-h, 240px) !important;
        align-items: stretch !important;
      }
      ${CONFIG.feedSelector} > * {
        align-self: stretch !important;
        margin: 0 !important;
        height: 100% !important;
        min-height: 0 !important;
      }
      /* 首页：标题放开到 3 行（B 站默认 2 行会截断长标题，
         截断后下方作者行上移，视觉上像被下一行卡片压住） */
      ${CONFIG.feedSelector} .bili-video-card__info--tit {
        -webkit-line-clamp: 3 !important;
        line-clamp: 3 !important;
        max-height: 66px !important;
        min-height: 48px !important;
      }
      /* 首页：隐藏空壳 / 幽灵格子 */
      ${CONFIG.feedSelector} > .feed-card:empty,
      ${CONFIG.feedSelector} > .bili-feed-card:empty {
        display: none !important;
      }
      /* 首页：被标记的广告卡 */
      ${CONFIG.feedSelector} > [data-bili-ad-hidden="1"] {
        display: none !important;
      }
      /* 首页：外壳 —— 广告卡被包在 .feed-card > .bili-feed-card 里时，
         内层隐藏后外层仍占一格，用 :has 把这类空壳一并隐藏 */
      ${CONFIG.feedSelector} > .feed-card:has(> [data-bili-ad-hidden="1"]),
      ${CONFIG.feedSelector} > .bili-feed-card:has(> [data-bili-ad-hidden="1"]) {
        display: none !important;
      }
      /* 首页：JS 标记的孤儿空壳（子元素全部不可见） */
      ${CONFIG.feedSelector} > [data-bili-ghost="1"] {
        display: none !important;
      }
      `);

      if (CONFIG.hideCarousel) {
        parts.push(`
      /* 首页：隐藏顶部大轮播 */
      ${CONFIG.feedSelector} > .recommended-swipe {
        display: none !important;
      }
        `);
      }
    }

    // ---------- 视频页 ----------
    if (CONFIG.cleanVideoPage) {
      parts.push(`
      /* 视频页：播放器下方的长条广告（WorkBuddy 等） */
      .ad-report.strip-ad,
      .ad-report.left-banner,
      .strip-ad-inner,
      /* 视频页：右上角小卡广告（千问等） */
      .video-card-ad-small,
      .video-card-ad-small-inner,
      /* 视频页：右侧栏底部横幅广告 */
      .ad-report.right-bottom-banner,
      .ad-report.ad-floor-exp,
      /* 视频页：右侧推荐列表里混入的社区/游戏推广卡 */
      .video-page-special-card-small,
      /* 视频页：弹幕列表区的贴片广告容器
         广告内容被 .ad-report 规则隐藏后，外层容器会留下一个灰色空白块 */
      .slide-ad-exp,
      .slide-gg,
      /* 兜底：其它 ad-report 广告位 */
      .ad-report {
        display: none !important;
      }
      `);
    }

    st.textContent = parts.join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  // ============================================================
  // 首页：广告卡判定
  // 双条件：stats 显示「广告/赞助」 且 链接在 cm.bilibili.com 推广域
  // ============================================================
  function isAdCard(card) {
    if (!card || !card.querySelector) return false;

    const statsHit = Array.from(card.querySelectorAll('.bili-video-card__stats--text'))
      .some(el => /^(广告|赞助)$/.test((el.textContent || '').trim()));
    if (!statsHit) return false;

    const links = Array.from(card.querySelectorAll('a[href]'));
    const domainHit = links.some(a => {
      try { return /(^|\.)cm\.bilibili\.com$/i.test(new URL(a.href, location.href).hostname); }
      catch (e) { return false; }
    });
    if (!domainHit) return false;

    return !links.some(a => /\/video\/BV[a-zA-Z0-9]+/.test(a.href));
  }

  function wrapOf(el) {
    return el.closest('.feed-card, .bili-feed-card, .floor-single-card') || el;
  }

  // ============================================================
  // 首页：按实测封面高度动态计算网格行高
  // 封面高度 = 列宽 × 0.5625（16:9），窗口变窄时封面变矮，
  // 写死行高会在窄窗留下大片空白，所以每次按真实尺寸算。
  // 组成：封面 + info 上边距 10 + 3 行标题 66 + 底部信息 17 + 余量 6
  // ============================================================
  function updateRowHeight(feed) {
    const img = feed.querySelector('.bili-video-card__image');
    if (!img) return;
    const coverH = img.getBoundingClientRect().height;
    if (!coverH) return;
    const rowH = Math.ceil(coverH + 10 + 66 + 17 + 6);
    const cur = feed.style.getPropertyValue('--bili-row-h');
    if (cur === rowH + 'px') return; // 没变就不重复设置
    feed.style.setProperty('--bili-row-h', rowH + 'px');
    log(`[首页] 行高调整为 ${rowH}px（封面 ${Math.round(coverH)}px）`);
  }

  // ============================================================
  // 首页：隐藏广告卡 + 清理被 Vue 重新包出的孤儿外壳
  // ============================================================
  function runHomePass(feed) {
    let hidden = 0;

    // --- 0. 行高自适应 ---
    updateRowHeight(feed);

    // --- 1. 隐藏广告卡本体 ---
    for (const vc of Array.from(feed.querySelectorAll('.bili-video-card'))) {
      if (!isAdCard(vc)) continue;
      const wrap = wrapOf(vc);
      if (!wrap || !feed.contains(wrap)) continue;
      if (wrap.dataset.biliAdHidden === '1') continue;

      wrap.dataset.biliAdHidden = '1';
      wrap.style.setProperty('display', 'none', 'important');
      hidden++;

      const title = (vc.querySelector('.bili-video-card__info--tit')?.title || '').trim();
      log(`[首页] 已隐藏广告卡：${title || '(无标题)'}`);
    }

    // --- 2. 清理孤儿外壳 ---
    // Vue 重渲染时可能在已隐藏的内层外再包一层 .feed-card，
    // 该外壳本身可见、占一格，但所有子元素都不可见 → 会留下空洞。
    for (const shell of Array.from(feed.children)) {
      if (!shell.classList) continue;
      if (!shell.classList.contains('feed-card') && !shell.classList.contains('bili-feed-card')) continue;
      if (shell.dataset.biliGhost === '1') continue;
      if (shell.getBoundingClientRect().height === 0) continue;

      const kids = Array.from(shell.children);
      if (!kids.length) continue; // 真·空壳交给 CSS :empty

      // 所有子元素都不可见 → 判定为孤儿外壳
      const allInvisible = kids.every(k => {
        if (getComputedStyle(k).display === 'none') return true;
        if (k.getBoundingClientRect().height === 0) return true;
        return false;
      });

      if (allInvisible) {
        shell.dataset.biliGhost = '1';
        shell.style.setProperty('display', 'none', 'important');
        hidden++;
        log('[首页] 已清理孤儿外壳');
      }
    }

    return hidden;
  }

  // ============================================================
  // 视频页：处理动态插入的广告（CSS 已覆盖，这里做兜底）
  // ============================================================
  const VIDEO_AD_SELECTORS = [
    '.ad-report',
    '.video-card-ad-small',
    '.video-page-special-card-small',
  ];

  function runVideoPass() {
    let hidden = 0;
    for (const sel of VIDEO_AD_SELECTORS) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        if (el.dataset.biliAdHidden === '1') continue;
        el.dataset.biliAdHidden = '1';
        el.style.setProperty('display', 'none', 'important');
        hidden++;
      }
    }
    if (hidden) log(`[视频页] 已隐藏 ${hidden} 个广告位`);
    return hidden;
  }

  function isVideoPage() {
    return /^\/video\/|\/bangumi\/play\//.test(location.pathname);
  }

  // ============================================================
  // 调度
  // ============================================================
  let timer = null;
  let scheduled = false;

  function schedule(feed) {
    if (scheduled) return;
    scheduled = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      scheduled = false;
      try {
        if (feed) {
          for (let i = 0; i < CONFIG.maxPasses; i++) {
            if (runHomePass(feed) === 0) break;
          }
        }
        if (CONFIG.cleanVideoPage && isVideoPage()) {
          runVideoPass();
        }
      } catch (e) {
        console.warn(PREFIX, '清理出错：', e);
      }
    }, CONFIG.throttleMs);
  }

  // ============================================================
  // 挂载
  // ============================================================
  let currentFeed = null;
  let observer = null;
  let bodyObserver = null;

  function attach(force) {
    injectStyle();

    const feed = document.querySelector(CONFIG.feedSelector);

    // 首页信息流
    if (feed && (force || feed !== currentFeed || !observer)) {
      if (observer) { observer.disconnect(); observer = null; }
      currentFeed = feed;

      observer = new MutationObserver((mutations) => {
        if (!mutations.some(m => m.addedNodes && m.addedNodes.length > 0)) return;
        schedule(feed);
      });
      observer.observe(feed, { childList: true, subtree: false });
      log('[首页] 已挂载到信息流');
    }

    // 视频页：整个播放器区域动态变化频繁，用 document 级观察者兜底
    if (CONFIG.cleanVideoPage && isVideoPage()) {
      if (!bodyObserver) {
        bodyObserver = new MutationObserver((mutations) => {
          if (!mutations.some(m => m.addedNodes && m.addedNodes.length > 0)) return;
          schedule(null);
        });
        bodyObserver.observe(document.body, { childList: true, subtree: true });
        log('[视频页] 已挂载全局观察者');
      }
    }

    schedule(feed);
    return true;
  }

  // ============================================================
  // 启动：SPA 路由 + 容器重建兜底
  // ============================================================
  let booted = false;

  function boot() {
    attach();

    if (booted) return;
    booted = true;

    ['pushState', 'replaceState'].forEach(name => {
      const orig = history[name];
      if (!orig) return;
      history[name] = function (...args) {
        const r = orig.apply(this, args);
        setTimeout(() => {
          // 路由切换后旧观察者可能指向已销毁的节点
          if (observer) { observer.disconnect(); observer = null; currentFeed = null; }
          attach(true);
        }, 400);
        return r;
      };
    });
    window.addEventListener('popstate', () => setTimeout(() => attach(true), 400));

    // 窗口尺寸变化：列宽变了 → 封面高度变了 → 行高必须重算
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const feed = document.querySelector(CONFIG.feedSelector);
        if (!feed) return;
        // 强制重算（清掉缓存值）
        feed.style.removeProperty('--bili-row-h');
        updateRowHeight(feed);
      }, 150);
    });

    setInterval(() => {
      const feed = document.querySelector(CONFIG.feedSelector);
      if (feed && feed !== currentFeed) attach();
      if (CONFIG.cleanVideoPage && isVideoPage()) runVideoPass();
    }, 2000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  log('脚本已加载 v1.7.0');
})();
