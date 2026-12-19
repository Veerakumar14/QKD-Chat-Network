# QKD Chat Network

**A Quantum Key Distribution and Secure Messaging Platform Based on the BB84 Protocol**

QKD Chat Network is a web-based application that simulates Quantum Key Distribution (QKD) using the BB84 protocol and enables secure communication through cryptographic key generation and authenticated encryption.

The system simulates communication between Alice and Bob, introduces optional eavesdropping through Eve, evaluates transmission security using Quantum Bit Error Rate (QBER), and uses the resulting cryptographic key material for encrypted messaging.

## Live Application

- **Frontend:** https://web-phi-rust-68.vercel.app/
- **Backend API:** https://qkd-chat-api.onrender.com
- **API Health Check:** https://qkd-chat-api.onrender.com/api/health
- **Source Code:** https://github.com/Veerakumar14/QKD-Chat-Network

## Project Overview

The application demonstrates the integration of quantum cryptography concepts with modern web technologies.

It provides an interactive environment to explore quantum key distribution, analyze potential eavesdropping attacks, generate shared cryptographic keys, and exchange encrypted messages.

### Key Features

**1. BB84 Quantum Key Distribution**
- Random bit and basis generation.
- Photon state preparation and transmission.
- Quantum measurement by Alice and Bob.
- Basis comparison and key sifting.

**2. Eavesdropping Simulation**
- No Eve – Ideal communication scenario.
- Full Eve – Complete intercept-resend simulation.
- Partial Eve – Partial photon interception.
- Noisy Channel – Communication with transmission errors.

**3. QBER Analysis**
- Calculates the Quantum Bit Error Rate.
- Estimates errors in the sifted key.
- Helps identify potential eavesdropping and channel interference.

**4. Cryptographic Key Generation**
- Error reconciliation.
- Privacy amplification.
- HKDF-based key derivation.
- 256-bit key generation.
- SHA-256 key fingerprinting.
- HMAC-based key confirmation.

**5. Secure Messaging**
- AES-256-GCM authenticated encryption.
- WebSocket-based real-time communication.
- Message confidentiality and integrity verification.
- Directional cryptographic keys.

**6. Interactive Dashboard**
- Experiment configuration and execution.
- Photon transmission visualization.
- Alice and Bob protocol monitoring.
- QBER and key statistics.
- Experiment results and replay.

## System Architecture

The project follows a modular monorepo architecture, separating the frontend, backend, quantum simulation engine, cryptographic operations, and shared protocol definitions.

```text
QKD-Chat-Network/
│
├── apps/
│   ├── web/                 # React frontend
│   └── api/                 # Fastify backend and WebSocket server
│
├── packages/
│   ├── bb84-engine/         # BB84 protocol simulation
│   ├── crypto/              # Key derivation and encryption
│   └── protocol/            # Shared schemas and message types
│
├── render.yaml              # Backend deployment configuration
├── pnpm-workspace.yaml      # Workspace configuration
├── pnpm-lock.yaml
└── package.json
```

### Component Responsibilities

| Component | Responsibility |
|---|---|
| Web | User interface and experiment dashboard |
| API | REST endpoints and WebSocket communication |
| BB84 Engine | Quantum state simulation and key sifting |
| Crypto | Key derivation, verification and encryption |
| Protocol | Shared data structures and validation schemas |

## BB84 Protocol Workflow

The application demonstrates the following communication process:

1. **Bit Generation:** Alice generates a random sequence of bits.
2. **Basis Selection:** Alice randomly selects a quantum basis for each bit.
3. **Photon Preparation:** Quantum states are prepared according to the selected bits and bases.
4. **Transmission:** The prepared states pass through the simulated quantum channel.
5. **Eavesdropping:** Eve may intercept and measure transmitted states.
6. **Measurement:** Bob independently selects measurement bases.
7. **Basis Comparison:** Alice and Bob compare their basis choices.
8. **Key Sifting:** Bits measured using matching bases are retained.
9. **QBER Estimation:** A sample is compared to estimate the error rate.
10. **Key Processing:** Error reconciliation and privacy amplification are performed.
11. **Key Derivation:** Cryptographic key material is derived for secure communication.
12. **Encrypted Messaging:** Messages are encrypted and exchanged using the established cryptographic keys.

### Protocol Flow

```text
             ALICE
               |
        Random Bit Generation
               |
         Basis Selection
               |
        Photon Preparation
               |
               v
         QUANTUM CHANNEL
               |
        Optional Eve Attack
               |
               v
              BOB
               |
          Measurement
               |
        Basis Comparison
               |
           Key Sifting
               |
          QBER Analysis
               |
       Error Reconciliation
               |
       Privacy Amplification
               |
        Key Derivation
               |
       SECURE CHAT SYSTEM
               |
       AES-256-GCM Encryption
```

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, TypeScript, Fastify |
| Communication | WebSocket |
| Quantum Simulation | BB84 Protocol |
| Encryption | AES-256-GCM |
| Key Derivation | HKDF |
| Hashing | SHA-256 |
| Authentication | HMAC, scrypt, bearer tokens |
| Validation | Zod |
| Database Support | Prisma, PostgreSQL (optional) |
| Package Management | pnpm |
| Frontend Hosting | Vercel |
| Backend Hosting | Render |

## Installation and Setup

### Prerequisites

- Node.js 22 or compatible version.
- pnpm 9.15.4.
- Git.

### 1. Clone the Repository

```bash
git clone https://github.com/Veerakumar14/QKD-Chat-Network.git
cd QKD-Chat-Network
```

### 2. Install Dependencies

```bash
pnpm install
```

### 3. Configure Environment Variables

Create `apps/web/.env`:

```env
VITE_API_URL=http://localhost:8787
```

For the deployed application:

```env
VITE_API_URL=https://qkd-chat-api.onrender.com
```

Configure the backend environment variables according to the API configuration.

### 4. Run the Application

Start the frontend and backend using the development scripts defined in the root `package.json` and individual workspace packages.

## Deployment

The application uses separate hosting platforms for the frontend and backend.

| Service | Platform | Deployment |
|---|---|---|
| Frontend | Vercel | React application |
| Backend | Render | Fastify API server |

The frontend communicates with the deployed backend through the `VITE_API_URL` environment variable.

The backend also uses `WEB_ORIGIN` to configure the permitted frontend origin.

**Deployment note:** The current backend deployment uses in-memory storage rather than a persistent PostgreSQL database. Stored data may be lost when the service restarts. Render's free instance may also experience a delay when waking from inactivity.

## Security Implementation

| Technology | Purpose |
|---|---|
| BB84 | Quantum key distribution simulation |
| QBER | Transmission error estimation |
| HKDF | Cryptographic key derivation |
| SHA-256 | Key fingerprint generation |
| HMAC | Key confirmation |
| AES-256-GCM | Authenticated message encryption |
| scrypt | Password hashing |

**Security Disclaimer:** This project is an educational software simulation. It does not use physical quantum hardware or establish a real quantum communication channel. It should not be considered a certified quantum-secure messaging system.

## Future Enhancements

- Persistent database integration.
- Advanced quantum attack simulations.
- Enhanced security analytics and experiment reports.
- Improved multi-user communication.
- Additional quantum cryptography protocols.
- Automated testing and security auditing.
- Performance and scalability improvements.

## Author

**Veerakumar14**

- GitHub: https://github.com/Veerakumar14
- Repository: https://github.com/Veerakumar14/QKD-Chat-Network

## License

No license has currently been specified. A license can be added by including a `LICENSE` file in the repository.
