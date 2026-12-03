# Bluesky Networks – Internal Portal (MERN)

```
bluesky-portal/
├── server/   → Express + MongoDB API  (Render.com)
├── client/   → React + Vite frontend  (Vercel)
└── b2-cors-rules.json → Backblaze B2 bucket CORS rules
```

Videos සහ images කෙලින්ම browser එකේ ඉඳන් **Backblaze B2** එකට upload වෙනවා. ඒ සඳහා පාවිච්චි කරන්නේ signed URLs. ඒ නිසා ලොකු video files Render server එක හරහා යන්නේ නෑ. Data ටික **MongoDB Atlas** එකේ තියෙනවා.

---

## 1. MongoDB Atlas (free)
1. https://cloud.mongodb.com → **Create cluster** කරන්න. M0 Free එක ඇති.
2. **Database Access** → අලුත් user කෙනෙක් හදන්න. Username සහ password එක සටහන් කරගන්න.
3. **Network Access** → `0.0.0.0/0` add කරන්න. Render එකේ IP එක වෙනස් වෙන නිසා මේක ඕනේ.
4. **Connect → Drivers** ගිහින් connection string එක copy කරගන්න. අගට `/bluesky_portal` එකතු කරන්න:
   `mongodb+srv://USER:PASS@cluster0.xxxx.mongodb.net/bluesky_portal`

## 2. Backblaze B2
1. **Buckets → Create a Bucket** කරන්න. නම `bluesky-portal-media` දාන්න, Files **Private** විදියට තියන්න.
2. Bucket එකේ **Endpoint** එක සටහන් කරගන්න. උදා: `s3.us-east-005.backblazeb2.com` නම් region එක `us-east-005`.
3. **Application Keys → Add a New Application Key** කරන්න. Access දෙන්න මේ bucket එකට විතරයි, Read and Write.
   එතකොට ලැබෙන `keyID` සහ `applicationKey` සටහන් කරගන්න. ⚠️ applicationKey එක පේන්නේ එක පාරයි.
4. **CORS rules** (මේක නැතුව browser එකෙන් upload වෙන්නේ නෑ):
   - `b2-cors-rules.json` file එකේ `https://bluesky-portal.vercel.app` කියන තැනට ඔයාගේ ඇත්ත Vercel URL එක දාන්න.
   - B2 web UI එකේ CORS settings වලින් S3 uploads වලට rules දාන්න බැරි වෙන්න පුළුවන්. ඒ නිසා B2 CLI එක පාවිච්චි කරන්න:
     ```bash
     pip install b2
     b2 account authorize            # master key / admin key
     b2 bucket update --cors-rules "$(cat b2-cors-rules.json)" bluesky-portal-media allPrivate
     ```

## 3. Backend → Render.com
1. මේ project එක GitHub repo එකකට push කරන්න.
2. Render → **New → Web Service** → ඔයාගේ repo එක තෝරන්න.
   - **Root Directory:** `server`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
3. **Environment** එකට `server/.env.example` එකේ තියෙන variables ඔක්කොම දාන්න. මේ ටික අනිවාර්යයි:
   `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`, `B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APP_KEY`
4. Deploy කරලා ඉවර වුණාම `https://<name>.onrender.com/api/health` open කරන්න. `{"ok":true}` පෙන්නුවොත් හරි.
5. **පළවෙනි accounts හදන්න:** Render dashboard → Shell → `npm run seed`
   (නැත්නම් ඔයාගේ computer එකේ `server/.env` හදලා `cd server && npm install && npm run seed` run කරන්න)

> Render free plan එකේ server එක විනාඩි 15ක් පාවිච්චි නොකළොත් නිදාගන්නවා. ඊට පස්සේ පළවෙනි request එකට තත්පර 30-50ක් යනවා. Deadline reminders නිතරම හරියට යන්න නම් **Starter ($7)** plan එක ගන්න, නැත්නම් UptimeRobot එකකින් `/api/health` එක විනාඩි 10කට සැරයක් ping කරන්න.

## 4. Frontend → Vercel
1. Vercel → **Add New Project** → එකම repo එක තෝරන්න.
   - **Root Directory:** `client`
   - Framework preset එක Vite කියලා auto detect වෙනවා.
2. Environment variable: `VITE_API_URL = https://<name>.onrender.com`
3. Deploy කරන්න. ලැබෙන Vercel URL එක Render එකේ `CLIENT_URL` එකටත්, B2 CORS rules වලටත් දාන්න.

## 5. Local එකේ run කරන්න
```bash
cd server && cp .env.example .env   # values දාන්න
npm install && npm run seed && npm run dev

cd ../client && cp .env.example .env   # VITE_API_URL=http://localhost:5000
npm install && npm run dev            # http://localhost:5173
```

---

## පළවෙනි logins (seed)
| නම | Username | Password | තනතුර |
|---|---|---|---|
| Manuja Rathnayake | `manuja` | `manuja123` | Founder & CEO (Owner – සියලු බලතල) |
| Dhanuji Rathnayake | `dhanuji` | `dhanuji123` | General Manager (videos submit කරන්නත් පුළුවන්) |
| Imasha Welivita | `imasha` | `imasha123` | Manager |
| Hiruka Gunathilaka | `hiruka` | `hiruka123` | Assistant Manager (Project) |
| Chamodhya Gunawardhana | `chamodhya` | `chamodhya123` | Model |

Passwords වෙනස් කරන්න **Admin › Staff & Permissions › (නම) › Security › Set password** යන්න.
Passwords database එකේ තියෙන්නේ bcrypt වලින් encrypt කරලා. ඒ නිසා පරණ password එක බලන්න බෑ, අලුත් එකක් set කරන්න විතරයි පුළුවන්.
Owner account එකට **My Profile › 2FA** on කරගන්න.

අලුත් අය (Editors, Graphic Designers, SEO, Script Writers, Customer Center Agents) ගත්තම **Admin › Staff › Add staff** යන්න. Role එක තෝරපු ගමන් ඒකට අදාළ default permissions ටික auto වැටෙනවා.

## Features 12
1. **Kanban Task Board:** Assigned → In Progress → Submitted → Revision → Approved → Published. Cards drag & drop කරන්න පුළුවන්, priority සහ deadlines තියෙනවා.
2. **Review & Revision loop:** Video එක portal එක ඇතුළෙම play කරලා බලන්න පුළුවන්. Approve කරන්න, නැත්නම් feedback එකක් එක්ක revision ඉල්ලන්න පුළුවන්. v1, v2… versions සේව් වෙනවා.
3. **Live Activity + Time tracker:** කවුද දැන් මොන task එකේද වැඩ කරන්නේ කියලා live පේනවා. Timer එකත් ඒකේම තියෙනවා.
4. **Project Code Names:** ඇත්ත channel/page නම් සහ links owner ට විතරයි පේන්නේ. API එකෙනුත් ඒවා වෙන කාටවත් යවන්නේ නෑ.
5. **Notifications:** In-app notifications තියෙනවා. ඕනේ නම් SMTP එකක් දාලා email notificationsත් යවන්න පුළුවන්. Deadline reminders, new device login alerts මේකට අයිතියි.
6. **Prompt & Template Library:** Task එකක් හදනකොට library එකෙන් එක click එකකින් prompt එකක් insert කරන්න පුළුවන්.
7. **Performance Analytics:** Completed tasks, turnaround time, revision rate, on-time % සහ hours බලන්න පුළුවන්.
8. **Content Calendar:** Publish dates calendar එකක පේනවා. Project එකෙන් හරි status එකෙන් හරි colour කරන්න පුළුවන්.
9. **Attendance + Leave:** Check-in/out කරන්න පුළුවන්. Leave request කරලා approve/reject කරන ක්‍රමයක් තියෙනවා.
10. **Payroll:** Base salary + approved tasks වල bonus. Allowances සහ deductions දාලා "Mark as paid" කරන්න පුළුවන්.
11. **Asset Library:** Logos, fonts, music, stock clips, intro/outro. කවුරු download කළත් audit log එකේ සටහන් වෙනවා.
12. **Security:** Login history (IP, device, browser, location), force logout, accounts disable කරන්න පුළුවන්, owner ට 2FA, සම්පූර්ණ audit log එකක් සහ announcements board එකක්.

**First login:** පළවෙනි පාර ලොග් වෙනකොට විතරක් පියවර 3කින් personal details ගන්නවා. ඊට පස්සේ **"Welcome to Bluesky Networks"** කියලා එයාගේ නම එක්ක animation එක පෙන්නනවා.
