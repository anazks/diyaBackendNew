# Champion Tyres API

Node.js + Express 5 + MongoDB (Mongoose) backend for the Champion Tyres app.

## Setup

```bash
cd backend
npm install
cp .env.example .env   # then fill in MONGODB_URI, JWT_SECRET, etc.
npm run dev            # auto-restarts on changes (nodemon)
# or
npm start
```

On first start the server creates indexes, a default admin (`SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD`) and the default manufacturers (MRF, Apollo). Change the admin password after first sign-in.

Check it is running: `GET http://localhost:4000/health`.

> MongoDB Atlas: the database user in `MONGODB_URI` must exist under **Database Access**, and your server's IP must be allowed under **Network Access**.

## Auth

One login for everyone. The returned `user.role` (`admin` or `staff`) decides which home screen the app opens.

```
POST /api/auth/login   { "username": "admin", "password": "admin" }
→ { "token": "<jwt>", "user": { "id", "name", "username", "role", "department" } }
```

Send the token on every other request: `Authorization: Bearer <jwt>`.

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/auth/me` | any | Current user |
| POST | `/api/auth/change-password` | any | `{ currentPassword, newPassword }` |
| GET | `/api/users` | admin | List users (`?role=staff`, `?includeInactive=true`) |
| POST | `/api/users` | admin | Create staff `{ name, username, password, department?, role? }` |
| PATCH | `/api/users/:id` | admin | Update name/department/role/active/password |
| DELETE | `/api/users/:id` | admin | Deactivate account (history kept) |
| GET | `/api/attendance` | any | Admin: all (`?date=YYYY-MM-DD&employee=`); staff: own |
| GET | `/api/attendance/today` | any | My record for today |
| POST | `/api/attendance/check-in` | staff | Start shift |
| POST | `/api/attendance/check-out` | staff | End shift |
| GET | `/api/shops` | any | List shops with `orderCount` (`?q=` searches name, area, address, owner, phone) |
| POST | `/api/shops` | admin | `{ name, area, address, ownerName, mobile, altMobile? }` |
| PATCH / DELETE | `/api/shops/:id` | admin | Update / delete (blocked while it has active requests) |
| GET / POST | `/api/manufacturers` | any / admin | List / add `{ name }` |
| DELETE | `/api/manufacturers/:id` | admin | Delete (only if no tyres use it) |
| GET | `/api/tyres` | any | List + `summary` (`?q=`, `?manufacturer=`, `?lowStock=true`) |
| POST | `/api/tyres` | admin | `{ manufacturer, size, rate, stock }` |
| PATCH / DELETE | `/api/tyres/:id` | admin | Update rate/stock/size / delete |
| POST | `/api/tyres/:id/adjust-stock` | admin | `{ change: 10 }` or `{ change: -2 }` (never below 0) |
| GET | `/api/orders` | any | Admin: all (`?status=`, `?shop=`, `?date=` accepted day). Staff: open + mine (`?scope=mine\|available`) |
| POST | `/api/orders` | admin | New request `{ shopId, items: [{ tyreId, quantity }], title?, details? }` |
| POST | `/api/orders/:id/accept` | staff | `{ latitude, longitude }` — only one staff member can take it |
| POST | `/api/orders/:id/complete` | staff | Staff who accepted it |
| POST | `/api/orders/:id/photos` | staff | multipart, field `photos` (up to 10 images, 8 MB each) |
| DELETE | `/api/orders/:id` | admin | Only requests nobody has accepted |
| GET | `/api/dashboard/summary` | admin | Counts for the Overview screen |

Order prices are always taken from the tyre records on the server when the request is saved (a snapshot), so later rate changes do not alter existing requests. If a quantity is more than current stock, the request is still saved and the response includes `warnings`.

Errors are returned as `{ "error": "message", "details"?: {...} }` with a matching HTTP status.

## Images (ImageKit)

Order photos are stored on [ImageKit](https://imagekit.io) (`https://ik.imagekit.io/fvhqwdo06`), not on the server disk — Render's disk is wiped on every deploy.

### Setup

Add these to `.env` locally and to the Render service's **Environment** settings (never commit them):

| Variable | Value |
| --- | --- |
| `IMAGEKIT_PUBLIC_KEY` | ImageKit dashboard → Developer options → Public key |
| `IMAGEKIT_PRIVATE_KEY` | ImageKit dashboard → Developer options → Private key (server only) |
| `IMAGEKIT_URL_ENDPOINT` | `https://ik.imagekit.io/fvhqwdo06` |

If the private key is missing the API still starts; image endpoints answer `503`.

### Endpoints (all need `Authorization: Bearer <token>`)

| Method & path | What it does |
| --- | --- |
| `GET /api/imagekit/auth` | Single-use `{ token, expire, signature, publicKey, urlEndpoint }` so the app can upload straight to ImageKit. Fetch a new one for every upload. |
| `POST /api/images` | Multipart field `file` → uploaded to `/uploads`. Returns `{ fileId, url, name, thumbnailUrl }`. |
| `DELETE /api/images/:fileId` | Admin only. Deletes the file from ImageKit. |
| `POST /api/orders` | Accepts `photos: [{ url, fileId }]` (already uploaded) along with the order. |
| `POST /api/orders/:id/photos` | JSON `{ photos: [{ url, fileId }] }`, or multipart field `photos` (server uploads them). |

Rules: JPG, PNG, WEBP or GIF, max 5 MB each, max 10 per request. Order photo URLs must be on the ImageKit endpoint above. Deleting an order also deletes its images from ImageKit.

### App (EmployeeTracker)

- `src/components/ImageUpload.js` — camera/gallery picker with preview, progress, retry and remove. Keep its list in the parent:

  ```js
  const [photoItems, setPhotoItems] = useState([]);
  <ImageUpload items={photoItems} setItems={setPhotoItems} folder="/uploads/orders" />
  // on save: uploadedPhotos(photoItems) → [{ url, fileId }]; block while isUploading(photoItems)
  ```

- `src/lib/imagekit.js` — `uploadToImageKit(asset, { folder, onProgress })` and `ikImage(url, { width })`, which returns an optimized URL such as `…/photo.jpg?tr=w-216,q-auto,f-auto`.
