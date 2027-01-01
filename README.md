# Tripmate-AI

An end-to-end travel planning application that combines a FastAPI web interface, a LangGraph multi-agent workflow, live flight data, hotel research, Groq-hosted language models, and PostgreSQL-backed conversation state.

[![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.169+-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![LangGraph](https://img.shields.io/badge/LangGraph-1.3+-1C3C3C)](https://langchain-ai.github.io/langgraph/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Checkpointing-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Available-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

[Repository](https://github.com/Amey-0806/Tripmate-AI) · [Local setup](#installation-and-local-setup) · [API reference](#api-documentation) · [Architecture](#system-architecture)

## Table of contents

- [What this project does](#what-this-project-does)
- [Visual showcase](#visual-showcase)
- [Implemented features](#implemented-features)
- [System architecture](#system-architecture)
- [Execution workflow](#execution-workflow)
- [Technical stack](#technical-stack)
- [Engineering decisions](#engineering-decisions)
- [Technical deep dive](#technical-deep-dive)
- [Installation and local setup](#installation-and-local-setup)
- [API documentation](#api-documentation)
- [Project structure](#project-structure)
- [Testing and evaluation](#testing-and-evaluation)
- [Deployment](#deployment)
- [Limitations and future improvements](#limitations-and-future-improvements)
- [Resources](#resources)

## What this project does

Tripmate-AI turns a natural-language travel request into a structured plan. A request may describe a destination, origin, travel duration, budget, companions, or interests; the application:

1. Parses the request for a flight route and fetches live flight/status records through AviationStack.
2. Searches the web with Tavily for hotel and destination information.
3. Sends the collected context to a Groq-hosted `openai/gpt-oss-120b` model to create a practical itinerary.
4. Produces a final Markdown response containing a summary, flight information, hotel suggestions, day-by-day itinerary, estimated budget, and recommendations.
5. Persists LangGraph state in PostgreSQL under a thread ID so repeated requests can remain associated with the same planning session.

The result is rendered safely in the browser, can be copied, and can be exported as an A4 PDF entirely from the frontend.

## Visual showcase

The repository does not currently contain screenshots or a recorded demo. The following real application views are available for a visual capture:

| Capture | Suggested file | What to show |
|---|---|---|
| Desktop landing view | `docs/screenshots/home.png` | The travel prompt, quick-prompt buttons, and planning guidance |
| Generated itinerary | `docs/screenshots/itinerary.png` | A completed Markdown response with copy and PDF controls |
| Mobile view | `docs/screenshots/mobile.png` | The responsive two-column layout collapsing to a single column |
| Error/loading state | `docs/screenshots/loading-error.png` | Loading feedback or an API validation/error response |

No placeholder image or invented screenshot is included until those assets exist.

## Implemented features

- **Structured travel request API:** `/api/travel` accepts a message and optional thread ID and returns the final answer plus agent results.
- **LangGraph agent pipeline:** The graph executes flight lookup, hotel research, itinerary generation, and final response generation in a fixed order.
- **Natural-language route parsing:** Destination and origin text is resolved to IATA airports using aliases, country data, city mappings, and the airportsdata package.
- **Live flight lookup:** AviationStack is queried for global flights or origin/destination-specific routes.
- **Web-based hotel research:** Tavily searches for hotel information and supplies titles, URLs, and short result excerpts.
- **PostgreSQL checkpointing:** LangGraph uses `PostgresSaver` so graph state is associated with a configurable thread ID.
- **Browser session continuity:** The frontend stores the returned thread ID in `localStorage`.
- **Safe Markdown rendering:** Markdown is parsed with Marked and sanitized with DOMPurify before insertion into the page.
- **Copy and PDF export:** Users can copy the rendered itinerary or generate `travel-plan.pdf` through html2pdf.js.
- **Keyboard and loading support:** Ctrl+Enter submits the form and the UI exposes loading, validation, and error states.
- **Health endpoint:** `/health` provides a lightweight service status response.

## System architecture

```mermaid
flowchart LR
    Browser["Browser UI<br/>Jinja page + JavaScript"]
    API["FastAPI application<br/>app.py"]
    Runner["run_travel_agent()<br/>Thread configuration"]
    Graph["LangGraph StateGraph"]

    Flight["Flight agent<br/>Route parsing + flight lookup"]
    Hotel["Hotel agent<br/>Tavily web search"]
    Itinerary["Itinerary agent<br/>Groq LLM"]
    Final["Final agent<br/>Groq LLM"]

    Aviation["AviationStack API"]
    Tavily["Tavily API"]
    Groq["Groq API<br/>openai/gpt-oss-120b"]
    Postgres[("PostgreSQL<br/>LangGraph checkpoints")]

    Browser -->|"POST /api/travel"| API
    API --> Runner
    Runner -->|"thread_id"| Graph
    Graph --> Flight --> Hotel --> Itinerary --> Final

    Flight --> Aviation
    Hotel --> Tavily
    Itinerary --> Groq
    Final --> Groq
    Graph <-->|"checkpoint state"| Postgres
    Final -->|"final answer"| Runner
    Runner -->|"JSON response"| API
    API -->|"rendered answer"| Browser
```

The browser sends a Pydantic-validated request to FastAPI. `run_travel_agent()` creates or reuses a UUID-style thread ID and invokes the compiled LangGraph graph. The graph executes four nodes in sequence, accumulates messages and result fields in `TravelState`, and stores checkpoints in PostgreSQL through `PostgresSaver`. FastAPI serializes the graph's final result back to the frontend.

## Execution workflow

```mermaid
flowchart TD
    Start(["User enters travel details"]) --> Submit["Browser validates non-empty text"]
    Submit -->|empty| FormError["Display inline validation error"]
    Submit -->|valid| Post["POST /api/travel"]
    Post --> FastValidation["FastAPI validates TravelRequest"]
    FastValidation -->|message empty| Http400["HTTP 400 JSON error"]
    FastValidation -->|valid| Thread["Reuse local thread ID or generate one"]
    Thread --> Invoke["Invoke LangGraph graph"]

    Invoke --> Flight["Flight agent"]
    Flight --> Route["Parse origin/destination/IATA route"]
    Route --> Aviation{"AviationStack key and API result"}
    Aviation -->|missing/empty/error| FlightFallback["Return structured flight fallback text"]
    Aviation -->|results| FlightData["Format live flight records"]
    FlightFallback --> Hotel
    FlightData --> Hotel

    Hotel --> TavilySearch["Run Tavily hotel/destination search"]
    TavilySearch --> Itinerary["Itinerary agent adds LLM-generated plan"]
    Itinerary --> Final["Final agent creates user-facing response"]
    Final --> Checkpoint["Save graph state to PostgreSQL"]
    Checkpoint --> Success["Return answer and agent results"]
    Success --> Render["Parse Markdown, sanitize, and render"]
    Render --> Actions["Copy or export the itinerary"]

    Post -->|API exception| Http500["HTTP 500 JSON error"]
    Invoke -->|checkpoint/API/LLM failure| Http500
```

The flight route parser supports direct IATA codes, `from X to Y`, `to Y from X`, `flights from X`, `flights to X`, country/city mentions, and global flight keywords. The graph is currently fixed; it does not dynamically choose agents or routes based on LLM tool calls.

## Technical stack

| Category | Technology | Purpose |
|---|---|---|
| Web framework | FastAPI | HTML routes, JSON API, Pydantic request validation, static file serving |
| Server | Uvicorn | ASGI development server and container entry point |
| Agent orchestration | LangGraph | Typed state graph and ordered multi-agent execution |
| LLM integration | LangChain Groq | Connects the itinerary and final agents to Groq |
| Model | `openai/gpt-oss-120b` | Generates itinerary and final response text |
| State persistence | PostgreSQL + LangGraph PostgresSaver | Stores graph checkpoints by thread ID |
| PostgreSQL driver | psycopg + psycopg binary/pool | Database connection and row handling |
| Flight data | AviationStack REST API | Live flight status and route records |
| Airport metadata | airportsdata + pycountry | IATA lookup, country codes, city and airport resolution |
| Web search | Tavily | Hotel and destination research |
| Configuration | python-dotenv | Loads environment variables from `.env` |
| Templating | Jinja2 | Renders the primary application page |
| Frontend | HTML, CSS, JavaScript | Responsive interface, fetch API, local storage, copy/PDF actions |
| Rendering/export | Marked, DOMPurify, html2pdf.js | Markdown parsing, sanitization, and browser-generated PDF |
| Packaging | pyproject.toml + uv.lock | Python 3.13 dependency and environment management |
| Deployment | Docker | Containerizes the Uvicorn/FastAPI process |

## Engineering decisions

### Sequential agent graph

The LangGraph state is a `TypedDict` containing chat messages, the original query, flight and hotel results, itinerary text, and an LLM call counter. A fixed graph order makes the data flow explicit:

```text
flight_agent -> hotel_agent -> itinerary_agent -> final_agent
```

Each downstream agent consumes fields populated by earlier nodes rather than making independent routing decisions.

### Thread-based state

The frontend sends a thread ID when available. The server creates a UUID only when no thread ID is supplied. The same configurable thread is passed to `travel_graph.invoke()`, allowing `PostgresSaver` to retrieve and continue persisted graph state.

### Resilient flight routing

The flight tool does more than pass text to an API. It:

- Normalizes punctuation and removes travel-related stop words.
- Resolves country and city names to IATA codes.
- Uses country-level and city-level preferred airports.
- Recognizes direct IATA codes and common route phrases.
- Falls back to the `DEFAULT_ORIGIN_IATA` value, defaulting to `DEL`, when one destination is found.

### Graceful service fallbacks

Missing flight credentials return text explaining that the live flight API is unavailable instead of raising into the API. Missing flight records, invalid JSON, network exceptions, and API error objects also produce readable fallback strings. The API route separately catches exceptions and returns an HTTP 500 JSON response.

### Browser-side document handling

Markdown returned by the final agent is sanitized before rendering. Copy uses the rendered text, and PDF export uses the hidden or displayed itinerary container rather than sending the document back to the server.

## Technical deep dive

### State and graph result

The graph accumulates message objects with `operator.add` and increments `llm_calls` for every agent stage that invokes or attempts an LLM-backed operation.

One important implementation detail: `llm_calls` is incremented by the flight, hotel, and itinerary agents even though only the itinerary and final agents call an LLM. The flight and hotel agents currently add one per completed node, making this field a node completion counter rather than a verified count of Groq API calls.

### API response shape

A successful `/api/travel` response includes:

```json
{
  "success": true,
  "thread_id": "user_<uuid>",
  "answer": "Markdown-formatted travel response",
  "flight_results": "Formatted live flight text",
  "hotel_results": "Tavily search results",
  "itinerary": "LLM-generated itinerary",
  "llm_calls": 4
}
```

## Installation and local setup

### Prerequisites

- Python 3.13, matching `.python-version` and `pyproject.toml`
- PostgreSQL with a connection URL
- Groq API key
- Tavily API key
- AviationStack API key for live flight results

### 1. Clone the repository

```bash
git clone https://github.com/Amey-0806/Tripmate-AI.git
cd Tripmate-AI
```

### 2. Create and activate an environment

Using `uv`:

```bash
uv sync
```

Using a standard virtual environment:

```bash
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1

# macOS/Linux
source .venv/bin/activate

python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

### 3. Configure environment variables

Create `.env` in the repository root. No `.env.example` is currently committed.

```dotenv
GROQ_API_KEY=your_groq_api_key
TAVILY_API_KEY=your_tavily_api_key
AVIATIONSTACK_API_KEY=your_aviationstack_api_key
DATABASE_URL=postgresql://user:password@host:5432/database

# Optional; DEL is used when this is not set
DEFAULT_ORIGIN_IATA=DEL

# Optional LangSmith tracing
LANGSMITH_TRACING=false
LANGSMITH_ENDPOINT=https://api.smith.langchain.com
LANGSMITH_API_KEY=your_langsmith_api_key
LANGSMITH_PROJECT=tripmate-ai
```

| Variable | Required | Purpose |
|---|---:|---|
| `GROQ_API_KEY` | Yes | Initializes `ChatGroq`; missing values stop backend import |
| `DATABASE_URL` | Yes | Connects `PostgresSaver`; SSL mode is appended if omitted |
| `TAVILY_API_KEY` | Yes for hotel search | Creates the Tavily client |
| `AVIATIONSTACK_API_KEY` | For flight data | Authorizes AviationStack live flight requests |
| `DEFAULT_ORIGIN_IATA` | No | Fallback origin IATA code; defaults to `DEL` |
| `LANGSMITH_*` | No | Optional LangChain/LangSmith tracing configuration |

Do not commit `.env`; it is ignored by the repository.

### 4. Start the application

```bash
uv run uvicorn app:app --reload --host 127.0.0.1 --port 8000
```

With an activated virtual environment:

```bash
python -m uvicorn app:app --reload --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000`. The same page is available at `/`.

> PostgreSQL must accept SSL or the configured connection must be suitable for the `sslmode=require` URL augmentation performed by `backend.py`.

## API documentation

### `GET /`

Returns the Jinja-rendered travel planning interface.

### `GET /health`

Lightweight service health check.

Example response:

```json
{
  "status": "ok",
  "message": "Travelmate-AI API is running"
}
```

### `POST /api/travel`

Runs the complete travel planning workflow.

Request body:

```json
{
  "message": "Plan a 5-day trip from Dhaka to Bangkok for a family on a moderate budget",
  "thread_id": "optional-existing-thread-id"
}
```

`thread_id` is optional. If omitted, the backend generates `user_<uuid>`.

Success response:

```json
{
  "success": true,
  "thread_id": "user_<uuid>",
  "answer": "## Trip Summary\n...",
  "flight_results": "Live flights from DAC to BKK\n...",
  "hotel_results": "1. **Hotel name**\n...",
  "itinerary": "A practical day-by-day itinerary",
  "llm_calls": 4
}
```

Validation response for an empty message:

```json
{
  "success": false,
  "error": "Message cannot be empty."
}
```

HTTP status: `400`

Unexpected backend or external service failure:

```json
{
  "success": false,
  "error": "The exception message"
}
```

HTTP status: `500`

The implementation currently exposes backend exception text in its 500 response.

### `GET /favicon.ico`

Returns an empty JSON object.

## Project structure

```text
.
├── app.py                       # FastAPI routes and API response handling
├── backend.py                   # LangGraph state, agents, tools, and PostgreSQL setup
├── Dockerfile                   # Python/Uvicorn container configuration
├── pyproject.toml               # Python 3.13 package metadata and uv dependencies
├── requirements.txt             # Pip-compatible dependency list
├── uv.lock                      # Locked uv dependency graph
├── test.py                      # Manual console entry point
├── src/
│   └── multi_agent_ai_system/
│       └── __init__.py          # Existing package entry placeholder
├── static/
│   ├── script.js                # Fetch, local thread state, Markdown, copy, PDF
│   └── style.css                # Responsive application styling
├── templates/
│   └── index.html               # Main travel planner interface
└── tools/
    ├── flight_tool.py            # IATA parsing and AviationStack integration
    └── tavily_search.py          # Tavily hotel/destination search
```

## Testing and evaluation

The repository does not contain an automated pytest suite. `test.py` is a manual console script that prompts for a travel request, invokes `run_travel_agent()`, and prints the final answer. It is not a formal test runner and is ignored by the current `.gitignore`.

Available verification:

```bash
python -m compileall app.py backend.py tools test.py
```

Manual smoke test:

```bash
python test.py
```

API smoke test with the server running:

```bash
curl http://127.0.0.1:8000/health
curl -X POST http://127.0.0.1:8000/api/travel ^
  -H "Content-Type: application/json" ^
  -d "{\"message\":\"Plan a budget weekend from Dhaka to Bangkok\"}"
```

In PowerShell, use `Invoke-RestMethod` instead if `curl.exe` argument parsing is inconvenient.

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/api/travel" `
  -ContentType "application/json" `
  -Body '{"message":"Plan a budget weekend from Dhaka to Bangkok"}'
```

No benchmark results or measured quality metrics are included because the repository does not publish them.

## Deployment

### Docker

Build and run:

```bash
docker build -t tripmate-ai .
docker run --env-file .env -p 8000:8000 tripmate-ai
```

The container starts Uvicorn on `0.0.0.0:8000`.

Runtime alignment should be verified before deployment: `Dockerfile` uses `python:3.11-slim`, while `.python-version`, `pyproject.toml`, and `uv.lock` specify Python 3.13. Update the Docker base image if the project is intentionally standardized on Python 3.13.

### Hosted PostgreSQL

Provide a reachable `DATABASE_URL` to the deployed process. `backend.py` appends `sslmode=require` when the URL does not already contain `sslmode=`.

### Deployment configuration

The deployment process must supply:

- `GROQ_API_KEY`
- `DATABASE_URL`
- `TAVILY_API_KEY`
- `AVIATIONSTACK_API_KEY` when live flight lookup is required
- Optional default-origin and LangSmith settings

No live deployment URL is documented in the repository.

## Limitations and future improvements

- **No automated tests:** Add API, route-parser, graph, and fallback tests before relying on the project in production.
- **No pricing search:** AviationStack provides flight status and route data; the application does not retrieve ticket prices.
- **Fixed graph:** Agent selection and branching are not dynamic; every request follows the same sequence.
- **External-service dependency:** Groq, Tavily, AviationStack, and PostgreSQL must be reachable for the full workflow.
- **Mutable search formatting:** The Tavily helper currently adds formatted results only for snippets longer than 300 characters, so short valid snippets may be omitted.
- **Broad exception exposure:** HTTP 500 responses expose raw backend exception text. A production API should sanitize or log this separately.
- **LLM call counter:** The field includes flight and hotel agent increments even when no LLM invocation occurs.
- **No live screenshots:** Visual assets should be added after running and capturing the application.
- **No database migration system:** `PostgresSaver.setup()` initializes checkpoint infrastructure, but a dedicated migration workflow is not present.
- **No streamed responses:** The API waits for the complete graph and returns a single JSON response.

Suitable next improvements include streaming Groq output, adding fare APIs, inserting retry and circuit-breaker logic, introducing structured tool-error states, adding authentication and per-user isolation, and replacing the manual script with automated pytest and integration coverage.

## Resources

- [LangGraph documentation](https://langchain-ai.github.io/langgraph/)
- [LangChain Python documentation](https://python.langchain.com/)
- [Groq documentation](https://console.groq.com/docs)
- [FastAPI documentation](https://fastapi.tiangolo.com/)
- [PostgreSQL documentation](https://www.postgresql.org/docs/)
- [AviationStack API](https://aviationstack.com/documentation)
- [Tavily documentation](https://docs.tavily.com/)
- [Pydantic documentation](https://docs.pydantic.dev/)
- [Uvicorn documentation](https://www.uvicorn.org/)

## Explore the project

Tripmate-AI demonstrates a complete request lifecycle across a browser frontend, typed agent graph, external tools, language models, and persistent PostgreSQL state. Explore the source and run the workflow locally to inspect how each stage contributes to the final itinerary.