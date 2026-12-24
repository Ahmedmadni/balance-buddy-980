

## متابعة آلية — 25 ديسمبر 2026، 02:45 الرياض
- أُجري بحث ويب عام حديث عن المستودع/PR #129، ثم فُحص GitHub عبر الاتصال المرتبط. أحدث رأس main قبل هذا التوثيق هو e0cad3ee799262ea9efb59a23753834f46e44b96 (commit 2026-12-24T22:46:32Z). أحدث commit ظاهر خلال نافذة الساعة غيّر مستند الخطة فقط (+18 سطرًا)، ولا توجد تغييرات كودية منشورة في ذلك الالتزام. سجل PR #129 أظهر تعليقًا أمنيًا جديدًا عند 2026-12-24T22:46:19Z من حساب مالك المستودع، وهو نفس نطاق التوثيق؛ لا يمكن استنتاج ما إذا كان النشاط يدويًا أو آليًا من GitHub وحده. لا يمكن رؤية تعديلات محلية غير منشورة.
- تم التحقق من تشغيلات push على SHA المطابق e0cad3ee799262ea9efb59a23753834f46e44b96 وفحص jobs والخطوات الفردية:
  - Regression run 51680835937: browser/database/application = 3/3 success.
  - Source Quality run 51680836008: quality/android-debug/android-smoke = 3/3 success، وشمل Android Debug APK وAndroid smoke.
  - Offline Android Beta run 51680835918: offline-core/offline-apk/offline-smoke/offline-debt-smoke/offline-installment-smoke = 5/5 success.
  - الإجمالي 11/11 وظيفة ناجحة على SHA واحد. الروابط: https://github.com/Ahmedmadni/balance-buddy-980/actions/runs/51680835937 ، https://github.com/Ahmedmadni/balance-buddy-980/actions/runs/51680836008 ، https://github.com/Ahmedmadni/balance-buddy-980/actions/runs/51680835918. هذا دليل CI ومحاكي فقط؛ لا يثبت اختبار هاتف حقيقي أو APK/AAB إنتاجي موقع.
- تم جلب #129 وقراءة diff الحالي. ما يزال Open/Draft وmerged=false، head b2b749afbf29c67233afbae1e5a87d654f8e64e6، base e7a5224b35202d3f6ee1b39ed0f9e1416461c67a، 3 commits/3 ملفات. metadata تعرض mergeable=true، لكن ذلك ليس بديلًا عن بوابات الأمان والقبول. لم يحدث merge أو rebase أو force-push.
- تأكدت قراءة main لملف src/lib/offline/device-store.ts: main الحالي لا يحتوي حارس الطابور من #129؛ saveDeviceVault وrecoverDeviceVault لا يزالان يستخدمان التحقق المباشر داخل exclusive القديم، ومع callback افتراضي () => true. أما رأس #129 فيضيف enqueueAuthorized لكنه يُبقي القيمة الافتراضية نفسها؛ لذا ثغرة تجاوز التفويض عند عدم تمرير callback ما زالت قائمة في PR نفسه. تعليق PR الأمني السابق (8048596812) ما زال ذا صلة ولم يظهر إصلاح جديد.
- نتيجة مراجعة الاستدعاءات: بحث GitHub عن saveDeviceVault/recoverDeviceVault لم ينتج نتائج موثوقة كافية لإثبات حصر كل call sites؛ يلزم checkout كامل وبحث محلي. لا يُفترض أن جعل callback مطلوبًا آمن قبل حصر الاستدعاءات وتحديثها.
- لم تتوفر في اتصال GitHub بيئة checkout/build/test تفاعلية لتعديل كود الإنتاج أو تشغيل اختبارات تكامل جديدة. لذلك لم يحدث تغيير برمجي. كما أن مصدر بوابات القبول التسع المستقلة لا يزال غير مثبت؛ 11 وظيفة CI ليست 9/9.
- #50 ما يزال مدمجًا عند Merge SHA 22bb6d2b85e011debbef5ce682f8a1b7099f602b. الفرع التاريخي لا يُعاد تنفيذه ما لم يظهر اختلاف فعلي جديد.
- المخاطر والخطوات: حظر دمج #129 حتى إزالة القيمة الافتراضية للتفويض، حصر call sites، وإضافة اختبارات production-path لسباقات تغيير كلمة المرور وإبطال جلسة فك التشفير وترقية الاسترداد؛ إثبات بوابات القبول التسع من مصدر موثوق؛ تشغيلها على SHA واحد ثم التحقق بعد الدمج. المراحل 27 و26B و28–32 لا تزال مفتوحة كما هو موثق أعلاه.
- لم تُمس بيانات الإنتاج أو النسخة السحابية، ولم تُستخدم أسئلة شخصية لفك التشفير. لا توجد مزامنة Drive تلقائية أو تجربة عتاد حقيقي أو إصدار نهائي موقع مثبتة.
