
const THREAD_STORAGE_KEY = "travel_thread_id";

let currentThreadId = null;
let latestAnswerMarkdown = "";


/* Safely restore the existing conversation */

try {
    currentThreadId = localStorage.getItem(THREAD_STORAGE_KEY);
} catch (error) {
    console.warn("Could not access local storage.");
}


/* Elements */

const travelForm = document.getElementById("travelForm");
const userInput = document.getElementById("userInput");

const sendBtn = document.getElementById("sendBtn");
const btnText = document.getElementById("btnText");
const btnLoader = document.getElementById("btnLoader");

const errorBox = document.getElementById("errorBox");
const resultSection = document.getElementById("resultSection");
const resultBox = document.getElementById("resultBox");

const copyBtn = document.getElementById("copyBtn");
const downloadBtn = document.getElementById("downloadBtn");


/* Quick Prompts */

document.querySelectorAll("[data-prompt]").forEach(button => {
    button.addEventListener("click", () => {
        userInput.value = button.dataset.prompt;
        userInput.focus();
    });
});


/* Loading State */

function setLoading(isLoading) {
    sendBtn.disabled = isLoading;
    userInput.disabled = isLoading;

    btnText.textContent = isLoading
        ? "Putting your plan together..."
        : "Create itinerary";

    btnLoader.classList.toggle("hidden", !isLoading);

    travelForm.setAttribute("aria-busy", String(isLoading));
}


/* Error Handling */

function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove("hidden");
}

function hideError() {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
}


/* Display Travel Plan */

function showResult(answer) {
    latestAnswerMarkdown = answer;

    if (
        typeof marked !== "undefined" &&
        typeof DOMPurify !== "undefined"
    ) {
        const parsedHTML = marked.parse(answer);

        resultBox.innerHTML = DOMPurify.sanitize(parsedHTML);
    } else {
        resultBox.textContent = answer;
    }

    resultSection.classList.remove("hidden");

    resultSection.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        block: "start"
    });
}


/* Send Travel Request */

async function sendMessage() {
    hideError();

    const message = userInput.value.trim();

    if (!message) {
        showError("Please enter some details about your trip.");
        userInput.focus();
        return;
    }

    setLoading(true);

    try {
        const response = await fetch("/api/travel", {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                message: message,
                thread_id: currentThreadId
            })
        });

        let data;

        try {
            data = await response.json();
        } catch {
            throw new Error("The server returned an invalid response.");
        }

        if (!response.ok || !data.success) {
            throw new Error(
                data.error || "Unable to create your travel plan."
            );
        }

        if (!data.answer) {
            throw new Error("The server did not return a travel plan.");
        }

        currentThreadId = data.thread_id || currentThreadId;

        if (currentThreadId) {
            try {
                localStorage.setItem(
                    THREAD_STORAGE_KEY,
                    currentThreadId
                );
            } catch (error) {
                console.warn("Could not save the conversation.");
            }
        }

        showResult(data.answer);

    } catch (error) {
        showError(
            error.message || "Something went wrong. Please try again."
        );

    } finally {
        setLoading(false);
    }
}


/* Form Submission */

travelForm.addEventListener("submit", event => {
    event.preventDefault();
    sendMessage();
});


/* Copy Travel Plan */

async function copyResult() {
    if (!latestAnswerMarkdown) {
        return;
    }

    const previousText = copyBtn.textContent;

    try {
        await navigator.clipboard.writeText(
            resultBox.innerText
        );

        copyBtn.textContent = "Copied!";

        setTimeout(() => {
            copyBtn.textContent = previousText;
        }, 1500);

    } catch (error) {
        showError("Could not copy the travel plan.");
    }
}

copyBtn.addEventListener("click", copyResult);


/* Download Travel Plan as PDF */

async function downloadPDF() {
    const pdfContent = document.getElementById("pdfContent");

    if (!latestAnswerMarkdown || !pdfContent) {
        showError("There is no travel plan available to download.");
        return;
    }

    if (typeof html2pdf === "undefined") {
        showError("The PDF library could not be loaded.");
        return;
    }

    const previousText = downloadBtn.textContent;

    downloadBtn.disabled = true;
    downloadBtn.textContent = "Preparing PDF...";

    const options = {
        margin: 0.55,

        filename: "travel-plan.pdf",

        image: {
            type: "jpeg",
            quality: 0.98
        },

        html2canvas: {
            scale: 2,
            useCORS: true,
            backgroundColor: "#ffffff"
        },

        jsPDF: {
            unit: "in",
            format: "a4",
            orientation: "portrait"
        },

        pagebreak: {
            mode: ["css", "legacy"]
        }
    };

    try {
        await html2pdf()
            .set(options)
            .from(pdfContent)
            .save();

    } catch (error) {
        showError("Could not generate the PDF. Please try again.");

    } finally {
        downloadBtn.disabled = false;
        downloadBtn.textContent = previousText;
    }
}

downloadBtn.addEventListener("click", downloadPDF);


/* Keyboard Shortcut */

document.addEventListener("keydown", event => {
    if (
        event.ctrlKey &&
        event.key === "Enter" &&
        !sendBtn.disabled
    ) {
        event.preventDefault();
        travelForm.requestSubmit();
    }
});
