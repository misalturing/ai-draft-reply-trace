/* @file content.js - Helper functions to read selection
Later we would like to insert the AI Draft Reply into the reply editor
*/

//Responds to messages from popup for selection or insertion
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request?.type === "PING") {
    // Simple ping to check if content script is loaded
    sendResponse({ success: true, message: "Content script is loaded" });
    return true;
  }

  if (request?.type === "GET_SELECTION") {
    // Get the current selection
    const selection = window.getSelection()?.toString() || "";
    sendResponse({ selection });

    return true; // Indicates that the response will be sent asynchronously
  }

  if (request?.type === "DEBUG_PAGE") {
    try {
      // Find all potential text input elements
      const elements = [];

      // Look for various types of text inputs
      const selectors = [
        '[data-testid*="tweetTextarea"]',
        '[data-testid*="replyTextarea"]',
        '[role="textbox"]',
        '[contenteditable="true"]',
        "textarea",
        'input[type="text"]',
      ];

      selectors.forEach((selector) => {
        const found = document.querySelectorAll(selector);
        found.forEach((el) => {
          const rect = el.getBoundingClientRect();
          const isVisible =
            rect.width > 0 &&
            rect.height > 0 &&
            window.getComputedStyle(el).display !== "none" &&
            window.getComputedStyle(el).visibility !== "hidden";

          elements.push({
            selector: selector,
            tagName: el.tagName,
            testId: el.getAttribute("data-testid"),
            role: el.getAttribute("role"),
            contentEditable: el.getAttribute("contenteditable"),
            visible: isVisible,
            dimensions: `${rect.width}x${rect.height}`,
            text: el.textContent || el.value || "N/A",
          });
        });
      });

      sendResponse({
        success: true,
        elements: elements,
        url: window.location.href,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      sendResponse({
        success: false,
        error: error.message || "An error occurred during debug",
      });
    }
    return true;
  }

  if (request?.type === "INSERT_REPLY") {
    try {
      const replyText = request?.replyText || "";

      if (!replyText) {
        sendResponse({ success: false, error: "No reply text provided" });
        return true;
      }

      // Try multiple strategies to find the reply box
      let editable = null;
      let insertionMethod = "";

      // Strategy 1: Look for the main reply textarea in the compose dialog
      const composeDialog = document.querySelector(
        '[data-testid="tweetTextarea_0"]'
      );
      if (composeDialog) {
        // Find the actual editable element within the compose area
        const textBox = composeDialog.querySelector(
          '[role="textbox"], [contenteditable="true"]'
        );
        if (textBox) {
          editable = textBox;
          insertionMethod = "compose-dialog";
        }
      }

      // Strategy 2: Look for reply-specific textarea
      if (!editable) {
        const replySelectors = [
          'div[data-testid="replyTextarea_0"]',
          'div[data-testid^="replyTextarea"]',
          'div[role="textbox"][data-testid*="reply"]',
          'div[contenteditable="true"][data-testid*="reply"]',
        ];

        for (const selector of replySelectors) {
          const el = document.querySelector(selector);
          if (el) {
            editable = el;
            insertionMethod = "reply-specific";
            break;
          }
        }
      }

      // Strategy 3: Look for any textarea in a reply context
      if (!editable) {
        const replyContext = document.querySelector(
          '[data-testid="replyDialog"], [role="dialog"]'
        );
        if (replyContext) {
          const textBox = replyContext.querySelector(
            '[role="textbox"], [contenteditable="true"], textarea'
          );
          if (textBox) {
            editable = textBox;
            insertionMethod = "reply-context";
          }
        }
      }

      // Strategy 4: Fallback to any visible textarea
      if (!editable) {
        const visibleTextareas = Array.from(
          document.querySelectorAll(
            '[role="textbox"], [contenteditable="true"], textarea'
          )
        ).filter((el) => {
          const rect = el.getBoundingClientRect();
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            window.getComputedStyle(el).display !== "none" &&
            window.getComputedStyle(el).visibility !== "hidden"
          );
        });

        if (visibleTextareas.length > 0) {
          editable = visibleTextareas[0];
          insertionMethod = "fallback-visible";
        }
      }

      if (!editable) {
        sendResponse({
          success: false,
          error:
            "Reply text area not found. Please ensure you're in a reply dialog.",
        });
        return true;
      }

      // Focus and insert the text
      editable.focus();

      let inserted = false;

      // Try execCommand first
      try {
        inserted = document.execCommand("insertText", false, replyText);
      } catch (e) {
        console.log("execCommand failed, trying fallback");
      }

      // Fallback: handle different element types
      if (!inserted) {
        if (editable.tagName === "TEXTAREA") {
          // For textarea elements
          const currentValue = editable.value || "";
          editable.value = currentValue + (currentValue ? " " : "") + replyText;
          editable.setSelectionRange(
            editable.value.length,
            editable.value.length
          );
        } else if (editable.contentEditable === "true") {
          // For contenteditable divs
          const currentText = editable.textContent || "";
          editable.textContent =
            currentText + (currentText ? " " : "") + replyText;

          // Set cursor to end
          const range = document.createRange();
          range.selectNodeContents(editable);
          range.collapse(false);
          const selection = window.getSelection();
          if (selection) {
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }
        inserted = true;
      }

      // Trigger input events to notify React/X
      try {
        editable.dispatchEvent(new Event("input", { bubbles: true }));
        editable.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (e) {
        console.log("Event dispatch failed");
      }

      sendResponse({
        success: true,
        method: insertionMethod,
        message: `Text inserted using ${insertionMethod} method`,
      });
    } catch (error) {
      sendResponse({
        success: false,
        error: error.message || "An error occurred during insertion",
      });
    }
    return true; // Indicates that the response will be sent asynchronously
  }
});
