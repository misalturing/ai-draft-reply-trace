/*
 * @file background.js :  Creates a context menu item on text selection for AI Draft Reply
 */

//Setting up event listener when extension is installed
chrome.runtime.onInstalled.addListener(() => {
  // Create a context menu item for AI Draft Reply
  chrome.contextMenus.create({
    id: "ai-draft-reply",
    title: "Get AI Draft Reply",
    contexts: ["selection"],
    documentUrlPatterns: ["https://twitter.com/*", "https://x.com/*"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "ai-draft-reply" && info.selectionText && tab?.id) {
    try {
      //Save the selected text so that popup can prefill
      await chrome.storage.session.set({
        lastSelection: info.selectionText || "",
      });

      // Open the action popup
      chrome.action.openPopup();
    } catch (error) {
      console.error("Error opening AI Draft Reply popup:", error);
    }
  }
});
