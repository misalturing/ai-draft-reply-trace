import { tones } from "./tones.js";
import { prompts } from "./prompts.js"; // Added import

/*
Grab selection from session or active tab calls Open AI with your stored key and shows the draft
*/

// Model Configuration System - follows OCP principle
const MODEL_CONFIGS = {
  "gpt-5": {
    api: "responses", // Different API for GPT-5
    maxTokensParam: "max_output_tokens", // Responses API uses max_output_tokens
    maxTokensValue: 60, // Back to the working value
    temperature: null, // GPT-5 doesn't support custom temperature - uses default (1.0)
    description: "Most advanced model",
    costOptimized: {},
  },
  "gpt-5-mini": {
    api: "responses", // Different API for GPT-5
    maxTokensParam: "max_output_tokens", // Responses API uses max_output_tokens
    maxTokensValue: 60, // Back to the working value
    temperature: null, // GPT-5 doesn't support custom temperature - uses default (1.0)
    description: "GPT-5 Mini",
    costOptimized: {},
  },
  "gpt-4o": {
    api: "chat",
    maxTokensParam: "max_tokens",
    maxTokensValue: 180,
    temperature: 0.7,
    description: "GPT-4 Omni",
  },
  "gpt-4o-mini": {
    api: "chat",
    maxTokensParam: "max_tokens",
    maxTokensValue: 180,
    temperature: 0.7,
    description: "Fast and cost-effective",
  },
  "gpt-4.1-mini": {
    api: "chat",
    maxTokensParam: "max_tokens",
    maxTokensValue: 180,
    temperature: 0.7,
    description: "GPT-4.1 Mini",
  },
};

// Default configuration for backward compatibility
const DEFAULT_MODEL_CONFIG = {
  api: "chat",
  maxTokensParam: "max_tokens",
  maxTokensValue: 180,
  temperature: 0.7,
  description: "Default configuration",
};

// Helper function to get model configuration
function getModelConfig(modelName) {
  return MODEL_CONFIGS[modelName] || DEFAULT_MODEL_CONFIG;
}

// Helper function to estimate GPT-5 costs
function estimateGPT5Cost(inputTokens, outputTokens = 150) {
  // GPT-5 pricing (approximate, check OpenAI for current rates)
  const inputCostPer1K = 0.005; // $0.005 per 1K input tokens
  const outputCostPer1K = 0.015; // $0.015 per 1K output tokens

  const inputCost = (inputTokens / 1000) * inputCostPer1K;
  const outputCost = (outputTokens / 1000) * outputCostPer1K;
  const totalCost = inputCost + outputCost;

  return {
    inputCost: inputCost.toFixed(4),
    outputCost: outputCost.toFixed(4),
    totalCost: totalCost.toFixed(4),
    inputTokens,
    outputTokens,
  };
}

// Extracts assistant text from Responses API payloads
function extractTextFromResponsesApi(data) {
  if (!data || typeof data !== "object") return "";
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }
  // Traverse data.output[*].content[*].text
  const output = Array.isArray(data.output) ? data.output : [];
  const chunks = [];
  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const c of content) {
      // Common shapes: { type: "output_text" | "text", text: string }
      if (typeof c?.text === "string" && c.text.trim())
        chunks.push(c.text.trim());
      // Some SDKs return { type: "output_text", content: string }
      if (typeof c?.content === "string" && c.content.trim())
        chunks.push(c.content.trim());
      // Rare shapes where value is directly the string
      if (typeof c === "string" && c.trim()) chunks.push(c.trim());
    }
  }
  return chunks.join("
").trim();
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function getSelectionFromPage() {
  const tab = await getActiveTab();
  if (tab?.id) {
    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tab.id, { type: "GET_SELECTION" }, (response) => {
        if (chrome.runtime.lastError || !response) {
          reject(chrome.runtime.lastError || "No response from content script");
        } else {
          resolve(response.selection);
        }
      });
    });
  }
  throw new Error("No active tab found");
}

async function getSelectionFromSession() {
  const sessionData = await chrome.storage.session.get("lastSelection");
  return sessionData.lastSelection || "";
}

function populateTones() {
  const toneSelect = document.getElementById('tone');
  if (!toneSelect) return;
  toneSelect.innerHTML = ''; // Clear existing options
  for (const tone of tones) {
    const option = document.createElement('option');
    option.value = tone.id;
    option.textContent = tone.name;
    toneSelect.appendChild(option);
  }
}

async function loadDefaults() {
  try {
    populateTones();
    // prefill models and tone
    const {
      model = "gpt-4o-mini",
      tone = "Concise",
      temperature = 0.7,
      maxTokens = 1000,
    } = await chrome.storage.local.get([
      "model",
      "tone",
      "temperature",
      "maxTokens",
    ]);
    document.getElementById("model").value = model;
    document.getElementById("tone").value = tone;

    let selected = await getSelectionFromSession();
    if (!selected) selected = await getSelectionFromPage();
    if (selected) document.getElementById("inputText").value = selected;
  } catch (error) {
    console.error("Error loading defaults:", error);
  }
}

async function openOptionsPage() {
  await chrome.runtime.openOptionsPage();
}

function setLoading(loading) {
  const btn = document.getElementById("generateBtn");
  btn.disabled = loading;
  btn.textContent = loading ? "🚀 Generating..." : "🚀 Generate";
}

async function generate() {
  setLoading(true);
  const inputText = document.getElementById("inputText").value.trim();
  const intent = document.getElementById("intent").value.trim();
  const model = document.getElementById("model").value.trim();
  const tone = document.getElementById("tone").value.trim();
  await chrome.storage.local.set({ model, tone });

  if (!inputText) {
    alert("No input text provided. Select a tweet or paste it in.");
    setLoading(false);
    return;
  }

  const { apiKey } = await chrome.storage.local.get("apiKey");
  if (!apiKey) {
    alert("API key is not set. Set your OpenAI API key in Options first.");
    setLoading(false);
    return;
  }

  // Get system prompt from prompts.js
  const systemPrompt = prompts[0].text; // Using the first prompt for now

  const userPrompt = (inputText, intent, tone, useResponsesAPI) => {
    if (useResponsesAPI) {
      // Use the exact instruction that worked before for GPT-5
      return `Reply to this tweet in a ${tone.toLowerCase()} tone: \"${inputText}\"\r\n\r\nIntent: ${intent || "write a helpful reply"}\r\n\r\nOutput only the final reply text (<= 40 tokens). Do not include any explanations, labels, or reasoning.`;
    }

    const selectedTone = tones.find(t => t.id === tone);
    const tonePrompt = selectedTone ? selectedTone.prompt : tones[0].prompt; // Fallback to default

    let promptText = `Tweet/Context:\r\n\"\"\"${inputText}\"\"\"\r\n\r\nUser intent: ${intent || "write a helpful reply"}\r\n\r\nTone: ${tonePrompt}\r\n\r\nWrite a single, natural reply suitable for Twitter (under 280 characters).`;

    return promptText;
  };

  try {
    const modelConfig = getModelConfig(model);
    const useResponsesAPI = modelConfig.api === "responses";
    const isGpt5 = model.includes("gpt-5"); // Fixed: Define isGpt5 variable

    const effectiveUserPrompt = userPrompt(
      inputText,
      intent,
      tone,
      useResponsesAPI
    );

    let draft = ""; // Declare draft variable at the top

    if (useResponsesAPI) {
      // Use Responses API for GPT-5
      const endpoint = "https://api.openai.com/v1/responses";
      const requestBody = {
        model,
        input: [
          { role: "system", content: systemPrompt },
          { role: "user", content: effectiveUserPrompt },
        ],
        text: { format: { type: "text" } },
        reasoning: { effort: "minimal" },
      };

      // Add tokens parameter
      requestBody[modelConfig.maxTokensParam] = modelConfig.maxTokensValue;

      console.log(
        "GPT-5 Responses API request:",
        JSON.stringify(requestBody, null, 2)
      );

      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      if (!resp.ok) {
        const errorText = await resp.text();
        console.error("API Error Response:", errorText);
        throw new Error(`API Error (${resp.status}): ${errorText}`);
      }

      const data = await resp.json();
      console.log(
        "GPT-5 Responses API Response:",
        JSON.stringify(data, null, 2)
      );

      // Extract text from Responses API format
      if (data.output) {
        for (const item of data.output) {
          if (item.content) {
            for (const content of item.content) {
              if (content.text) {
                draft += content.text;
              }
            }
          }
        }
      }

      draft = draft.trim();
    } else {
      // Use Chat Completions API for GPT-4 models (original working implementation)
      const endpoint = "https://api.openai.com/v1/chat/completions";
      const requestBody = {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: effectiveUserPrompt },
        ],
      };

      // Add temperature only if supported by the model
      if (modelConfig.temperature !== null) {
        requestBody.temperature = modelConfig.temperature;
      }

      // Add tokens parameter
      requestBody[modelConfig.maxTokensParam] = modelConfig.maxTokensValue;

      console.log(
        "Request body for",
        model,
        ":",
        JSON.stringify(requestBody, null, 2)
      );

      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      if (!resp.ok) {
        const errorText = await resp.text();
        console.error("API Error Response:", errorText);
        throw new Error(`API Error (${resp.status}): ${errorText}`);
      }

      const data = await resp.json();
      console.log("API Response:", JSON.stringify(data, null, 2));

      // Original working extraction logic for GPT-4
      draft = data?.choices?.[0]?.message?.content?.trim() || "";

      if (!draft) {
        // Fallback extraction methods
        draft = extractTextFromResponsesApi(data);
      }
    }

    if (!draft) {
      console.error("No content found in response. Full response:", data);
      throw new Error("No content generated. Check console for details.");
    }

    // Clean up the draft (remove any quotes or formatting artifacts)
    draft = draft.replace(/^[\"']|[\"']$/g, ""); // Remove surrounding quotes
    draft = draft.replace(/^\s*-\s*/, ""); // Remove leading dashes
    // Aggressively remove em-dashes and replace with appropriate alternatives
    draft = draft.replace(/—/g, ". "); // Replace em-dash with period and space
    draft = draft.replace(/\s+/g, " "); // Clean up multiple spaces
    draft = draft.trim();

    document.getElementById("outputText").value = draft;

    // Auto-copy the generated draft to clipboard
    try {
      await navigator.clipboard.writeText(draft);
      // Show brief feedback that it was copied
      const copyBtn = document.getElementById("copyBtn");
      const originalText = copyBtn.textContent;
      copyBtn.textContent = "✅ Copied!";
      setTimeout(() => {
        copyBtn.textContent = originalText;
      }, 1500);
    } catch (copyError) {
      console.log("Auto-copy failed:", copyError);
    }

    // Optional: cost estimate for GPT-5
    if (isGpt5) {
      const inputTokens = systemPrompt.length + effectiveUserPrompt.length;
      const costEstimate = estimateGPT5Cost(
        inputTokens,
        modelConfig.maxTokensValue
      );
      console.log(
        `💰 GPT-5 Cost Estimate: $${costEstimate.totalCost} (${costEstimate.inputTokens} input + ${costEstimate.outputTokens} output tokens)`
      );
    }
  } catch (e) {
    console.error("Generation error:", e);
    document.getElementById("outputText").value = `Error: ${e.message}`;
  } finally {
    setLoading(false);
  }
}

async function copyDraft() {
  const val = document.getElementById("outputText").value;
  if (!val) return;
  try {
    await navigator.clipboard.writeText(val);
    const copyBtn = document.getElementById("copyBtn");
    const originalText = copyBtn.textContent;
    copyBtn.textContent = "✅ Copied!";
    setTimeout(() => {
      copyBtn.textContent = originalText;
    }, 1000);
  } catch (error) {
    console.error("Copy failed:", error);
  }
}

async function insertDraft() {
  const val = document.getElementById("outputText").value;
  if (!val) return;

  const tab = await getActiveTab();
  if (!tab?.id) return;

  try {
    // Show inserting status
    const insertBtn = document.getElementById("insertBtn");
    const originalText = insertBtn.textContent;
    insertBtn.textContent = "Inserting...";
    insertBtn.disabled = true;

    // First check if content script is loaded
    let res;
    try {
      res = await new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tab.id, { type: "PING" }, (response) => {
          if (chrome.runtime.lastError) {
            return reject(chrome.runtime.lastError);
          }
          resolve(response);
        });
      });
    } catch (error) {
      // Content script not loaded, try to inject it
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"],
        });
        // Wait a moment for script to initialize
        await new Promise((resolve) => setTimeout(resolve, 100));
      } catch (injectError) {
        throw new Error(
          "Content script could not be loaded. Please refresh the page and try again."
        );
      }
    }

    // Now try the actual insertion
    res = await new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(
        tab.id,
        { type: "INSERT_REPLY", replyText: val },
        (response) => {
          if (chrome.runtime.lastError) {
            return reject(chrome.runtime.lastError);
          }
          resolve(response);
        }
      );
    });

    if (res?.success) {
      // Success - show brief feedback
      const insertBtn = document.getElementById("insertBtn");
      insertBtn.textContent = "✅ Inserted!";
      setTimeout(() => {
        insertBtn.textContent = originalText;
        insertBtn.disabled = false;
      }, 1500);

      // Show success message with method used
      if (res.method) {
        console.log(`Insertion successful using: ${res.method}`);
      }
    } else {
      // Show error but keep popup open - text is already copied
      const errorMessage = `Insertion failed: ${res?.error || "Unknown error"}\r\n\r\n✅ Your reply is already copied to clipboard!\r\n\r\nYou can paste it manually (Ctrl+V) into the Twitter reply box.`;

      alert(errorMessage);
      const insertBtn = document.getElementById("insertBtn");
      insertBtn.textContent = originalText;
      insertBtn.disabled = false;
    }
  } catch (error) {
    // Show error but keep popup open - text is already copied
    const errorMessage = `Insertion failed: ${error.message || "Unknown error"}\r\n\r\n✅ Your reply is already copied to clipboard!\r\n\r\nYou can paste it manually (Ctrl+V) into the Twitter reply box.`;

    alert(errorMessage);
    const insertBtn = document.getElementById("insertBtn");
    insertBtn.textContent = "🚀 Insert";
    insertBtn.disabled = false;
  }
}

document.getElementById("generateBtn").addEventListener("click", generate);
document.getElementById("copyBtn").addEventListener("click", copyDraft);
document.getElementById("insertBtn").addEventListener("click", insertDraft);
document
  .getElementById("openOptions")
  .addEventListener("click", openOptionsPage);

// init
loadDefaults();


// Add a listener for messages from the background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "SELECTION_UPDATED") {
    document.getElementById("inputText").value = request.selection;
  }
});
