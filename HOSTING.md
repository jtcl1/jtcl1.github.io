# رفع الموقع على jtcl1.com + لوحة التحكم + الإحصائيات

كل حاجة هنا مجانية، ما عدا الدومين نفسه (حوالي 10 دولار في السنة).

| الحاجة | فين |
|---|---|
| الموقع | https://jtcl1.com |
| صفحة اللينكات + مولّد QR | https://jtcl1.com/links ، و https://jtcl1.com/links?qr= تفتح المولّد على طول |
| لوحة التعديل | https://jtcl1.com/admin |
| الإحصائيات | https://jtcl1.com/admin/insights.html |

## إزاي اللوحة شغالة
- كل محتوى الموقع موجود في `src/cms/*.json`: النصوص، والمسيرة، والسوشيال، والبراندات، والمطبوعات، والمواقع، وصفحة اللينكات، والإعدادات.
- لوحة التعديل (Sveltia CMS) بتعدّل الملفات دي، وبترفع الصور على `public/uploads` وتحولها WebP لوحدها.
- كل ما تدوس Save، التعديل بيتحفظ على GitHub، وCloudflare بيعيد بناء الموقع وينزل في حوالي دقيقة.
- مقاسات الصور بتتحسب لوحدها، فمش محتاج تكتب عرض وطول.

---

## 1) GitHub (مكان حفظ الموقع)
1. اعمل حساب على github.com.
2. اعمل Repository جديد **Private** اسمه `jtcl1-portfolio`.
3. ارفع فولدر `F:\JtcL1-Portfolio\site` عليه. ده محتاج برنامج Git أو GitHub Desktop على الكمبيوتر، وClaude يقدر يرفعه لما تديله الإذن.
4. في `public/admin/config.yml` غيّر `repo: OWNER/jtcl1-portfolio` لاسم حسابك، مثلاً `jtcl1/jtcl1-portfolio`.

## 2) Cloudflare (الاستضافة + الدومين)
1. اعمل حساب على cloudflare.com.
2. اشتري الدومين من **Domain Registration → Register** (`jtcl1.com`). Cloudflare بيبيعه بسعر التكلفة.
3. **Workers & Pages → Create → Pages → Connect to Git**، واختار الـ repo:
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable: `NODE_VERSION` = `22`
4. بعد أول Deploy: **Custom domains → Set up a custom domain** → `jtcl1.com`، وكمان `www.jtcl1.com`.

## 3) الإحصائيات (Insights)
1. **Web Analytics → Add a site** → `jtcl1.com` → انسخ الـ **token**.
   - حطه في اللوحة: **⚙️ الإعدادات → Analytics → Cloudflare Web Analytics token**.
   - أو فعّل Web Analytics من إعدادات مشروع Pages نفسه.
2. علشان صفحة Insights تجيب الأرقام: **My Profile → API Tokens → Create Token → Custom** بصلاحية `Account → Account Analytics → Read`.
3. في مشروع Pages: **Settings → Variables and Secrets** ضيف:
   - `CF_API_TOKEN` = التوكن اللي فات (Secret)
   - `CF_ACCOUNT_ID` = رقم الحساب، موجود في رابط الداشبورد
   - `CF_SITE_TAG` = الـ Site tag، من Web Analytics → الموقع → Manage site
4. عدّاد التفاعل (تحميل الـ CV، وضغطات اللينكات، ومسح الـ QR...):
   - **Workers & Pages → KV → Create namespace** باسم `jtcl1-stats`.
   - في Pages: **Settings → Bindings → Add → KV namespace**: الاسم `STATS`، واختار `jtcl1-stats`.

## 4) قفل اللوحة والإحصائيات بإيميلك (مهم)
**Zero Trust → Access → Applications → Add → Self-hosted**:
- Domain: `jtcl1.com`، وPaths: `admin*` و `api/insights*`
- Policy: **Allow** → Emails → إيميلك. هيوصلك كود على الإيميل كل ما تدخل.

> صفحة الإحصائيات بترفض أي طلب ما عداش من القفل ده. ولو احتجت تجرّب من غيره، ضيف متغير `ALLOW_NO_ACCESS = 1` مؤقتاً.

## 5) الدخول على لوحة التعديل
- **من أي جهاز:**
  1. GitHub → **Settings → Developer settings → Fine-grained tokens → Generate**.
  2. اختار الـ repo بتاعك بس، وصلاحية **Contents: Read and write**.
  3. افتح `jtcl1.com/admin` → **Sign In Using Access Token** → الصق التوكن.
- **من الكمبيوتر من غير نت:** شغّل الموقع محلياً، وافتح `http://localhost:4321/admin/index.html` من Chrome أو Edge → **Work with Local Repository** → اختار فولدر `F:\JtcL1-Portfolio\site`. ده محتاج يكون الفولدر Git repo، يعني خطوة 1 تكون خلصت.

## جاهز في الموقع من دلوقتي (مش محتاج حاجة منك)
- `public/_headers`: هيدرز أمان، والصور والخطوط بتتخزن عند الزائر شهر فالموقع يفتح أسرع، واللوحة ما بتتأرشفش في جوجل.
- `public/_redirects` لينكات مختصرة:
  - `jtcl1.com/cv` → يحمّل الـ CV على طول
  - `jtcl1.com/qr` → مولّد الـ QR
  - `jtcl1.com/link` → صفحة اللينكات
- `robots.txt` و `/sitemap.xml`: كل صفحات العملاء بتتضاف لوحدها، والـ sitemap بتبعته لـ Google Search Console بعد الرفع.
- صفحة 404 بستايل الموقع.
- صورة المعاينة `og.jpg` (1200×630)، ودي اللي بتظهر لما حد يبعت اللينك على واتساب أو لينكد إن.

## ملاحظات
- **فليب بوك جديد من PDF:** الأسهل إن Claude يحوله صور بالسكريبت (`source/tools/prep_print.py`). أو ترفع صور الصفحات بالترتيب من اللوحة في **📚 المطبوعات**.
- **عميل سوشيال جديد:** **📱 السوشيال ميديا** → الكاتيجوري → **Add** → اكتب الـ slug بالإنجليزي، مثلاً `new-brand`، وصفحته هتبقى `/work/new-brand/`.
- **نسخة احتياطية** من الداتا القديمة قبل التحويل موجودة في `F:\JtcL1-Portfolio\source\backup-data-2026-12-12`.
