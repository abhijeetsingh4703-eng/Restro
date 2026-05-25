# Restro

Restro is an advanced, AI-powered POS and Restaurant Management SaaS. Built to streamline operations for restaurant owners, staff, and customers, Restro offers a suite of modern features including AI Menu Scanning, multi-tenant restaurant management, kitchen display systems, and interactive customer ordering templates.

## 🚀 Features

- **Multi-Tenant Architecture:** Host multiple restaurants under a single platform, each with their own unique menus, tables, and settings.
- **AI Menu Scanner:** Restaurant owners can simply upload a picture of their physical menu, and the AI will automatically extract and digitize the items, categories, and prices.
- **Dynamic Customer Templates:** Diners can scan a table QR code and browse the menu using beautiful, customizable UI templates (e.g., Royal 3D, Premium Customer).
- **Kitchen Order Tickets (KOT):** Real-time order dispatch to kitchen displays for seamless communication between waiters and chefs.
- **Inventory & Stock Management:** Automatically track stock levels. If an ingredient runs out, the associated menu items are marked as "Out of Stock" instantly.
- **Admin Dashboard & Analytics:** Comprehensive insights, QR code generation, billing, and staff management in one centralized hub.

## 🛠 Tech Stack

- **Frontend:** Next.js (React), Tailwind CSS, Shadcn UI
- **Backend:** Node.js, Express.js
- **Database:** MongoDB
- **AI/OCR:** Tesseract.js (for physical menu parsing)
- **Real-time:** Socket.IO

## 📦 Installation & Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/abhijeetsingh4703-eng/Restro.git
   cd Restro
   ```

2. **Install Backend Dependencies**
   ```bash
   cd server
   npm install
   ```

3. **Install Frontend Dependencies**
   ```bash
   cd ../client
   npm install
   ```

4. **Environment Variables**
   Create a `.env` file in the `server` directory and configure your MongoDB URI:
   ```env
   PORT=5000
   MONGO_URI=your_mongodb_connection_string
   ```
   Create a `.env.local` file in the `client` directory:
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:5000/api
   ```

5. **Run the Application**
   Start the backend and frontend in separate terminals:
   
   **Terminal 1 (Backend):**
   ```bash
   cd server
   npm run dev
   ```
   
   **Terminal 2 (Frontend):**
   ```bash
   cd client
   npm run dev
   ```

## 📸 Screenshots

<img width="1919" height="927" alt="Screenshot 2026-05-25 185629" src="https://github.com/user-attachments/assets/beb41b81-ffdd-40bd-8f66-0e5303ca0bbb" />
<img width="1919" height="927" alt="Screenshot 2026-05-25 185458" src="https://github.com/user-attachments/assets/233244e7-fe1c-49c6-848c-5fbfcd8ee854" />
<img width="1919" height="928" alt="Screenshot 2026-05-25 185445" src="https://github.com/user-attachments/assets/ee74d68d-69ba-45a0-9677-edd4b341ae1e" />
<img width="1919" height="925" alt="Screenshot 2026-05-25 185432" src="https://github.com/user-attachments/assets/d5d4b42c-d46d-4f8a-8bef-46e649d9a2a7" />
<img width="1919" height="928" alt="Screenshot 2026-05-25 185417" src="https://github.com/user-attachments/assets/3ae11352-41ff-4817-b867-17e4fb6fab80" />


