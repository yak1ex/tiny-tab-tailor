"use strict";

import {
  shouldIgnoreUrl,
  collectRemovals,
  keeperForUrl,
} from "./dedup.js";

const AUTO_DEDUP_KEY = "autoDedup";
const MENU_ITEM_ID = "toggle-auto-dedup";
const CMD_CLOSE_DUPLICATES = "close-duplicates";
const CMD_TOGGLE_AUTO_DEDUP = "toggle-auto-dedup";
const BADGE_COLOR_ON = "#1a73e8";
const BADGE_COLOR_OFF = "#5f6368";

async function getAllTabs() {
  return chrome.tabs.query({});
}

async function isAutoDedupEnabled() {
  const result = await chrome.storage.session.get(AUTO_DEDUP_KEY);
  return result[AUTO_DEDUP_KEY] !== false;
}

async function setAutoDedup(enabled) {
  await chrome.storage.session.set({ [AUTO_DEDUP_KEY]: enabled });
  chrome.contextMenus.update(MENU_ITEM_ID, { checked: enabled }).catch(() => {});
}

async function flipAutoDedup() {
  const enabled = !(await isAutoDedupEnabled());
  await setAutoDedup(enabled);
  flashBadge(enabled ? "ON" : "OFF", enabled ? BADGE_COLOR_ON : BADGE_COLOR_OFF);
}

async function closeDuplicateTabs() {
  const { duplicates, tabIdsToRemove } = collectRemovals(await getAllTabs());
  if (tabIdsToRemove.length > 0) {
    await chrome.tabs.remove(tabIdsToRemove);
  }
  return { closedCount: tabIdsToRemove.length, duplicateGroups: duplicates.length };
}

async function handleTabUrl(tab, url) {
  if (shouldIgnoreUrl(url)) return;

  const keeper = keeperForUrl(await getAllTabs(), url);
  if (!keeper || keeper.id === tab.id) return;

  const wasActive = tab.active === true;
  await chrome.tabs.remove(tab.id);
  if (wasActive) {
    await chrome.tabs.update(keeper.id, { active: true });
    await chrome.windows.update(keeper.windowId, { focused: true });
  }
}

function flashBadge(text, color = BADGE_COLOR_ON) {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text: String(text) });
  setTimeout(() => chrome.action.setBadgeText({ text: "" }), 3000);
}

async function runManualDedup() {
  const result = await closeDuplicateTabs();
  flashBadge(result.closedCount);
  console.log(
    `TinyTabTailor: closed ${result.closedCount} duplicate tabs in ${result.duplicateGroups} groups`
  );
}

async function createMenu() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: MENU_ITEM_ID,
    title: "Automatically close duplicate tabs",
    type: "checkbox",
    checked: await isAutoDedupEnabled(),
    contexts: ["action"],
  });
}

chrome.runtime.onInstalled.addListener(createMenu);

chrome.runtime.onStartup.addListener(() => setAutoDedup(true));

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ITEM_ID) return;
  await setAutoDedup(info.checked === true);
});

chrome.action.onClicked.addListener(runManualDedup);

chrome.commands.onCommand.addListener(async (command) => {
  if (command === CMD_CLOSE_DUPLICATES) {
    await runManualDedup();
  } else if (command === CMD_TOGGLE_AUTO_DEDUP) {
    await flipAutoDedup();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  if (!(await isAutoDedupEnabled())) return;
  try {
    await handleTabUrl(tab, changeInfo.url);
  } catch (error) {
    console.error("TinyTabTailor: error handling tab:", error);
  }
});
