import { sync } from "./schedule.js";

// Chỉ thức dậy khi tới mốc giờ hoặc khi Chrome khởi động, xong việc lại ngủ
chrome.alarms.onAlarm.addListener(sync);
chrome.runtime.onStartup.addListener(sync);
chrome.runtime.onInstalled.addListener(sync);
