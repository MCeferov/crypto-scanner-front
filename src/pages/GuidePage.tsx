import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Header } from '../components/Layout/Header';

/**
 * İstifadəçi bələdçisi: coin səhifəsi, "Qərar mühərriki" və "AI analiz"
 * tablarındakı hər bölmənin sadə izahı. Məzmun sırf data-dır (aşağıdakı
 * GUIDE) — yeni bölmə əlavə etmək üçün yalnız oraya element yazmaq kifayətdir.
 * Hər bölmənin #id lövbəri var: /guide#email-alerts kimi birbaşa keçid olur.
 */

type Block =
  | { p: string }
  | { list: (string | [string, string])[] }
  | { steps: string[] }
  | { tip: string }
  | { warn: string }
  | { table: { head: string[]; rows: string[][] } };

interface Item {
  id: string;
  title: string;
  /** Saytdakı görünüşü (böyük hərflərlə başlıq və s.) */
  badge?: string;
  body: Block[];
}

interface Group {
  id: string;
  title: string;
  intro?: string;
  items: Item[];
}

const GUIDE: Group[] = [
  {
    id: 'start',
    title: 'Başlanğıc',
    items: [
      {
        id: 'quick-start',
        title: '3 addımda başlamaq',
        body: [
          {
            steps: [
              '"Bazarlar" səhifəsindəki cədvəldə istədiyiniz coin-in (məsələn BTC) üstünə klikləyin.',
              'Açılan səhifədə ortada qrafik, sağda (telefonda qrafikin altında) iki tab görünür: "Qərar mühərriki" və "AI analiz".',
              '"Qərar mühərriki" tabında bölmələrin başlığına klikləyin — bölmə açılır, bir də klikləyəndə bağlanır.',
            ],
          },
          { tip: 'Ən etibarlı vəziyyət: Qərar mühərrikində CONFIRMED siqnal var, Multi-Timeframe eyni istiqamətdədir və AI analizdə Confidence 70%-dən yuxarıdır.' },
        ],
      },
      {
        id: 'terms',
        title: 'Əsas anlayışlar',
        body: [
          {
            list: [
              ['LONG', 'qiymətin qalxacağı tərəf (alış).'],
              ['SHORT', 'qiymətin düşəcəyi tərəf (satış).'],
              ['Şam (bar)', 'seçilmiş zaman aralığında qiymətin hərəkəti — məsələn 15m = 15 dəqiqəlik şam.'],
              ['Timeframe (TF)', 'şamın uzunluğu: 1m, 5m, 15m, 30m, 1h, 4h, 1d.'],
              ['Entry', 'giriş qiyməti.'],
              ['Stop Loss (SL)', 'zərəri məhdudlaşdırmaq üçün çıxış qiyməti.'],
              ['TP1 / TP2 / TP3', 'mənfəət hədəfləri (Take Profit).'],
              ['R:R', 'risk/qazanc nisbəti — 2 o deməkdir ki, potensial qazanc riskin 2 qatıdır.'],
              ['Skor', '0–100 arası texniki uyğunluq göstəricisi. Qazanma ehtimalı DEYİL.'],
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'workflow',
    title: 'Necə istifadə etməli (iş prinsipi)',
    intro: 'Bölmələrin nə olduğunu yox, onlarla NECƏ işləməyi izah edir: nəyi izləmək, hansı siqnalda nə etmək və növbəti siqnalın gəlmə ehtimalı. Rəqəmlər real tarixçədən hesablanıb (aşağıda mənbə var).',
    items: [
      {
        id: 'daily-routine',
        title: 'Gündəlik iş axını',
        body: [
          {
            steps: [
              'Əvvəlcə coin-i və interval-ı (1h və ya 4h tövsiyə olunur) seçin.',
              '"Strategy Tester" → "Server backtest" açın, 5 000–10 000 şamla test edin. Profit Factor 1-dən kiçikdirsə bu coin + interval cütlüyü ilə işləməyin — başqasını yoxlayın.',
              'Uyğun cütlük tapdınızsa "Email bildirişləri"ndən həmin interval üçün CONFIRMED siqnallara abunə olun (Min skor 70+). İndi saytda oturmağa ehtiyac yoxdur.',
              'Email gələndə saytı açın və aşağıdakı "Siqnal gələndə yoxlama siyahısı"nı keçin.',
              'Əməliyyata girdinizsə yalnız TP1, Stop və əks siqnalı izləyin (cədvələ baxın).',
            ],
          },
        ],
      },
      {
        id: 'signal-actions',
        title: 'Hansı siqnal gələndə nə etməli',
        body: [
          {
            table: {
              head: ['Siqnal', 'Nə deməkdir', 'Nə etməli'],
              rows: [
                ['EARLY (erkən)', 'Şərtlər yaranmağa başlayıb, hələ təsdiq yoxdur.', 'DİQQƏTLİ OLUN, amma GİRMƏYİN. Qrafikə baxın, planı hazırlayın, CONFIRMED gözləyin.'],
                ['CONFIRMED (təsdiqli)', 'Bütün əsas şərtlər ödənib — qərar nöqtəsi.', 'Yoxlama siyahısını keçin. Hamısı uyğundursa plandakı Entry / Stop / TP ilə girin.'],
                ['TP1 vuruldu', 'Birinci hədəfə çatıldı.', 'Mövqenin bir hissəsini bağlayın (məs. 50%) və stopu giriş qiymətinə (break-even) çəkin.'],
                ['TP2 / TP3 vuruldu', 'Növbəti hədəflər.', 'Daha bir hissə bağlayın; qalanını trailing stop ilə saxlaya bilərsiniz.'],
                ['STOP vuruldu', 'Ssenari işləmədi.', 'Mövqe bağlanır. Yenidən "qisas" üçün girməyin — növbəti CONFIRMED-i gözləyin.'],
                ['Əks CONFIRMED', 'Sistem tərsi istiqamətdə təsdiqli siqnal verdi.', 'Açıq mövqeyi bağlayın (tərsinə çevirmək məcburi deyil).'],
                ['Trend / rejim dəyişməsi', 'Bazarın xarakteri dəyişdi.', 'Açıq mövqeyə yenidən baxın, stopu sıxlaşdırmağı düşünün. Yeni giriş üçün siqnal deyil.'],
              ],
            },
          },
        ],
      },
      {
        id: 'next-signal-odds',
        title: 'Növbəti siqnalın gəlmə ehtimalı',
        body: [
          { p: 'Bir siqnal gələndən sonra tarixdə adətən nə baş verib (təxmini, bütün coin və intervallar üzrə orta):' },
          {
            table: {
              head: ['Siqnaldan sonra', 'Ehtimal', 'Mənası'],
              rows: [
                ['EARLY → 10 şam ərzində CONFIRMED (eyni tərəf)', '≈ 10%', 'Gəlirsə adətən 4–5 şam sonra. EARLY-lərin çoxu təsdiqlənmir.'],
                ['EARLY → əvvəlcə əks siqnal', '≈ 21%', 'Hər 5 EARLY-dən biri tərsinə dönür.'],
                ['EARLY → heç nə olmur', '≈ 69%', 'Ən çox rast gəlinən nəticə — ona görə EARLY-də girmək olmaz.'],
                ['CONFIRMED → 10 şam ərzində əks siqnal', '≈ 9%', 'Təsdiqli siqnal nadir hallarda tez tərsinə dönür.'],
                ['CONFIRMED → TP1-ə çatır', '≈ 51%', 'Təxminən yarı halda.'],
                ['TP1-dən sonra → TP2-yə çatır', '≈ 32%', 'TP1-dən sonra mənfəəti qismən götürmək buna görə vacibdir.'],
                ['TP2-dən sonra → TP3-ə çatır', '≈ 47%', ''],
                ['Bütün əməliyyatların qazanma faizi', '≈ 42%', '15m: 37%, 1h: 43%, 4h: 48% — interval böyüdükcə nəticə yaxşılaşır.'],
              ],
            },
          },
          { warn: 'Standart (Balanced) ayarlarla tarixdə orta nəticə MƏNFİ olub (əməliyyat başına təxminən −0.26R). Yəni sistem "kor-koranə hər siqnala gir" üçün deyil — filtr və idarəetmə ilə istifadə üçündür. Hər coin və interval fərqlidir, ona görə əvvəlcə Server backtest edin.' },
          { p: 'Mənbə: BTC, ETH, SOL, BNB, XRP, DOGE, ADA, LINK; 15m (6 000 şam), 1h (5 000), 4h (3 000); Balanced ayarlar; 8 514 EARLY və 1 012 CONFIRMED siqnal, 1 010 əməliyyat. Hesablama tarixi: dekabr 2026. Keçmiş nəticə gələcəyə zəmanət deyil.' },
        ],
      },
      {
        id: 'entry-checklist',
        title: 'Siqnal gələndə yoxlama siyahısı',
        body: [
          { p: 'CONFIRMED gəldikdə girməzdən əvvəl bunları yoxlayın. 2-dən çox "yox" varsa — keçin.' },
          {
            list: [
              ['Interval', '1h və ya 4h-dırmı? 15m-də nəticələr ən zəifdir.'],
              ['Backtest', 'Bu coin + interval üçün Server backtest Profit Factor > 1 idimi?'],
              ['Multi-Timeframe', 'Böyük interval(lar) eyni istiqaməti göstərirmi?'],
              ['R:R', 'Ticarət planında R:R ən azı 1.5–2-dirmi?'],
              ['Skor', '75+ daha yaxşıdır (tarixdə 75+ siqnallar bir az daha çox qazanıb: 44% vs 41%) — amma skor tək başına qərar deyil.'],
              ['AI analiz', 'Flip risk YÜKSƏK deyil və Confidence 60%+ olmalıdır.'],
              ['Xəbər', 'Yaxın saatlarda mühüm xəbər (FED, CPI və s.) yoxdur?'],
            ],
          },
          { tip: 'Risk qaydası: bir əməliyyatda balansın 1–2%-dən çoxunu riskə atmayın. Parametrlərdə Balans və Risk / əməliyyat yazsanız mövqe ölçüsünü sistem özü hesablayır.' },
        ],
      },
      {
        id: 'what-to-watch',
        title: 'Nəyi izləməli, nəyə fikir verməməli',
        body: [
          {
            list: [
              ['İzləyin', 'CONFIRMED siqnallar, TP1/Stop xəbərdarlıqları, Multi-Timeframe, AI Flip risk.'],
              ['Yalnız fon üçün', 'EARLY siqnallar, ayrı-ayrı indikatorların BUY/SELL göstərişləri, Market analizi — "hazırlıq" üçündür, giriş üçün yox.'],
              ['Fikir verməyin', 'Hər şamda dəyişən rəqəmlər (canlı skor, cari şam). Siqnallar yalnız bağlanmış şamda yaranır.'],
            ],
          },
        ],
      },
      {
        id: 'composite',
        title: 'Siqnal Cəmi (Σ) — hamısı bir indikatorda',
        badge: 'Σ SİQNAL CƏMİ',
        body: [
          { p: 'Harada: coin səhifəsində qrafikin ÜSTÜNDƏ rəngli "Σ Siqnal Cəmi" düyməsi və qrafikin ALTINDA "Yandır" düyməli zolaq. Yalnız icazə verilmiş hesablarda (daxil olduqdan sonra) görünür.' },
          { p: 'İndikator seçmək lazım deyil — hamısı içindədir və qruplara bölünüb. Hər qrup ayrıca yoxlanılır: bir indikatorun siqnalı kifayət deyil, qrupdakı indikatorların əksəriyyəti EYNİ ANDA eyni istiqaməti göstərməlidir.' },
          {
            table: {
              head: ['Qrup', 'İndikatorlar', 'Razılıq şərti'],
              rows: [
                ['Trend', 'EMA 3/5, Supertrend, ADX/DMI, Keltner Channel', '4-dən ən azı 3-ü eyni istiqamətdə'],
                ['Momentum', 'RSI, Stoch RSI, CCI, MACD, TRIX, TSI', '6-dan ən azı 4-ü eyni istiqamətdə'],
                ['Həcm', 'OBV, Həcm təzyiqi, Relative Volume', '3-dən ən azı 2-si (həcm yoxdursa nəzərə alınmır)'],
              ],
            },
          },
          {
            table: {
              head: ['Siqnal', 'Şərt'],
              rows: [
                ['BUY', 'Trend razıdır AL + Momentum razıdır AL + Həcm SAT tərəfdə deyil.'],
                ['STRONG BUY', 'Trend 4/4 + Momentum ən azı 5/6 + Həcm AL + ADX ≥ 20 (trend güclüdür) + struktur enən deyil.'],
                ['SELL / STRONG SELL', 'Eyni şərtlər, tərs istiqamətdə.'],
              ],
            },
          },
          { p: 'İndikatorlar arasında gecikmə: adətən bir trend indikatoru o birindən 2–3 şam gec dönür. Bunu azaltmaq üçün hər indikatorun "erkən dönməsi" izlənir — onun göstəricisi (məs. MACD histoqramı, EMA 3 ilə 5 arasındakı məsafə) 2 şam ardıcıl zəifləyib yarıdan çox kiçilibsə, kəsişməni gözləmədən səsi yeni istiqamətə verilir (paneldə ↻ işarəsi). Real tarixçədə bu, siqnalı orta hesabla 1–2 şam tez verib.' },
          {
            list: [
              ['Qrafikin altındakı zolaq', 'cari vəziyyət: məsələn "Trend 4/4 AL · Momentum 5/6 AL · Həcm 2/3 AL". "Ətraflı" — hər indikatorun səsi, ADX, struktur, gecikmə ölçüsü və keçmiş test.'],
              ['Qrafikdə', 'rəngli oxlar: yaşıl = BUY, böyük tünd yaşıl = STRONG BUY, qırmızı = SELL, böyük tünd qırmızı = STRONG SELL. Yazı istəyə görə açılır.'],
              ['Qrafikdə göstər', 'menyudan yalnız STRONG, yalnız BUY və ya yalnız SELL seçmək olar.'],
              ['Təkrar qoruması', 'eyni istiqamətdə ardıcıl siqnal verilmir; BUY-dan sonra güclənərsə bir dəfə STRONG BUY gəlir.'],
            ],
          },
          { warn: 'Bu indikator Qərar mühərrikini dəyişmir, onun indikator hesablamalarını (eyni parametrlərlə) oxuyur. Siqnal yalnız bağlanmış şamda yaranır və sonradan dəyişmir. Keçmiş test komissiyasız və stopsuz hesablanır — müqayisə üçündür, investisiya tövsiyəsi deyil.' },
        ],
      },
    ],
  },
  {
    id: 'engine',
    title: 'Qərar mühərriki',
    intro: 'Coin səhifəsində qrafikin yanındakı "Qərar mühərriki" tabı. İndikatorları birləşdirib siqnal, giriş/stop/hədəf planı və statistika verir.',
    items: [
      {
        id: 'top-bar',
        title: 'Yuxarıdakı idarə sətri',
        body: [
          {
            list: [
              ['Zaman seçimi (1m, 15m, 1h…)', 'analizin hansı intervalda aparılacağını seçir.'],
              ['"qrafiklə"', 'işarəlidirsə, zaman qrafikdə seçdiyinizlə avtomatik eyni olur.'],
              ['SAFE', 'yalnız bağlanmış şamlarla hesablayır — siqnal sonradan dəyişmir. Tövsiyə olunur.'],
              ['FAST', 'hələ bağlanmamış şamı da hesablayır — siqnal tez görünür, amma şam bağlananda yox ola bilər.'],
              ['AGGRESSIVE / BALANCED / CONSERVATIVE', 'cari rejim. Aggressive — çox siqnal, Conservative — az, amma daha seçici.'],
              ['SERVER ● / BRAUZER', 'hesablama harada gedir. Normalda "SERVER ●" (canlı, yalnız bağlanmış şamlar). FAST rejimdə və ya server əlçatmaz olanda "BRAUZER" — bu da normaldır. Üstünə klikləyib dəyişmək olar.'],
            ],
          },
        ],
      },
      {
        id: 'status',
        title: 'Status nişanı',
        badge: 'yuxarıdakı rəngli nişan',
        body: [
          { p: 'Son siqnalı göstərir, məsələn "CONFIRMED LONG 78". Yaşıl — alış (LONG), qırmızı — satış (SHORT).' },
          {
            list: [
              ['EARLY', 'erkən xəbərdarlıq — şərtlər yaranmağa başlayıb (qırıq xətli nişan).'],
              ['CONFIRMED', 'təsdiqlənmiş siqnal — şərtlər tam ödənib.'],
              ['"Yeni siqnal yoxdur"', 'hazırda giriş şərtləri yoxdur — gözləmək də qərardır.'],
            ],
          },
        ],
      },
      {
        id: 'market-analysis',
        title: 'Bazar analizi',
        badge: 'BAZAR ANALİZİ',
        body: [
          { p: 'Bazarın ümumi "xarakteri": trend (yüksəliş / eniş / yatay), bazar vəziyyəti, volatillik (nə qədər sürətli hərəkət edir), aktiv strategiya, struktur və ADX (trendin gücü).' },
          { tip: 'Volatillik qırmızıdırsa bazar çox sürətli hərəkət edir — stop-lar asan vurula bilər, ehtiyatlı olun.' },
        ],
      },
      {
        id: 'signal-analysis',
        title: 'Siqnal analizi',
        badge: 'SİQNAL ANALİZİ',
        body: [
          { p: 'LONG Score və SHORT Score — alış və satış tərəfinin texniki gücü (0–100). Zolaqdakı xətt siqnal həddidir: skor onu keçəndə siqnal yaranır.' },
          { p: 'Aşağıda siqnalı hansı indikatorların təsdiqlədiyi, sinxronizasiya faizi, siqnal keyfiyyəti (A, B…), gecikmə və cəza xalları (məsələn, ziddiyyətli göstəricilər) yazılır.' },
          { warn: 'Skor qazanma ehtimalı deyil — sadəcə texniki şərtlərin nə qədər uyğun olduğunu göstərir.' },
        ],
      },
      {
        id: 'decision-groups',
        title: 'Qərar qrupları',
        badge: 'QƏRAR QRUPLARI',
        body: [
          { p: 'Skorun hansı hissələrdən yarandığı: trend, momentum, həcm, qiymət hərəkəti, struktur, volatillik, MTF, dəstək/müqavimət. Yaşıl zolaq — alış, qırmızı — satış tərəfi. Sağdakı rəqəm qrupun çəkisidir, "off" — qrup bu an hesaba qatılmır.' },
        ],
      },
      {
        id: 'indicators',
        title: 'İndikator statusu',
        badge: 'İNDİKATOR STATUSU',
        body: [
          { p: 'Hər indikatorun (RSI, MACD, EMA və s.) hazırkı dəyəri və istiqaməti. Yaşıl nöqtə — müsbət, qırmızı — mənfi, boz — neytral.' },
        ],
      },
      {
        id: 'trade-plan',
        title: 'Əməliyyat məlumatı',
        badge: 'ƏMƏLİYYAT MƏLUMATI',
        body: [
          { p: 'Siqnal varsa hazır plan:' },
          {
            list: [
              ['Entry, Stop Loss, TP1–TP3', 'giriş, zərəri dayandırma və mənfəət hədəfləri.'],
              ['R:R', 'risk/qazanc nisbəti. Qırmızıdırsa nisbət minimumdan aşağıdır.'],
              ['Risk məbləği, mövqe ölçüsü, marja', 'balansınıza görə nə qədər alınmalı və nə qədər riskə girdiyiniz.'],
              ['TP xalis / SL xalis itki', 'komissiya çıxılmaqla gözlənilən nəticə.'],
              ['Təxmini likvidasiya', 'leverage ilə işləyirsinizsə — bu qiymətə çatarsa mövqe bağlanır.'],
            ],
          },
          { tip: 'Rəqəmlərin düzgün olması üçün "Parametrlər" bölməsində öz balansınızı, risk faizinizi və leverage-i yazın.' },
          { warn: 'Başlıqda "(hipotetik)" yazılıbsa aktiv siqnal yoxdur — bu sadəcə hesablama nümunəsidir, giriş tövsiyəsi deyil.' },
        ],
      },
      {
        id: 'multi-timeframe',
        title: 'Multi-Timeframe',
        badge: 'MULTI-TIMEFRAME',
        body: [
          { p: 'Eyni coin-in fərqli intervallardakı istiqaməti: ▲ yüksəliş, ▼ eniş, — yatay. Kursoru üzərinə gətirəndə RSI və ADX görünür.' },
          { tip: 'Bütün intervallar eyni istiqamətdədirsə siqnal daha etibarlıdır. Kiçik və böyük interval ziddirsə ehtiyatlı olun.' },
        ],
      },
      {
        id: 'adaptive',
        title: 'Adaptiv parametrlər',
        badge: 'ADAPTİV PARAMETRLƏR',
        body: [
          { p: 'Sistemin bazar vəziyyətinə və son nəticələrə görə avtomatik tənzimlədiyi dəyərlər (siqnal həddi, stop məsafəsi, sinxron pəncərə). Sadəcə məlumat üçündür — heç nə etməyə ehtiyac yoxdur.' },
        ],
      },
      {
        id: 'recent-signals',
        title: 'Son siqnallar',
        badge: 'SON SİQNALLAR',
        body: [
          { p: 'Bu coin və interval üzrə son siqnallar: vaxt, növ və skor. Siqnallar qrafikdə də işarə kimi görünür: EL = Early Long (erkən alış — hazırlaş), CL = Confirmed Long (təsdiqli alış), ES / CS — satış üçün eyni; yanındakı rəqəm skordur. Qrafikin üstündəki "EL/CL" düyməsi bu işarələri, "TP/SL" düyməsi isə açıq əməliyyatın Entry / Stop / TP1–TP3 xətlərini ayrı-ayrı açıb-bağlayır.' },
        ],
      },
      {
        id: 'alert-log',
        title: 'Alert jurnalı',
        badge: 'ALERT JURNALI',
        body: [
          { p: 'Bu səhifə açıq olarkən yaranan xəbərdarlıqlar (yeni siqnal, TP/SL vurulması, trend dəyişməsi). Brauzer bildirişini Parametrlər bölməsindən aktiv edə bilərsiniz.' },
          { warn: 'Səhifə bağlananda bu xəbərdarlıqlar işləmir. Sayt bağlı olanda xəbər almaq üçün "Email bildirişləri" bölməsindən istifadə edin.' },
        ],
      },
      {
        id: 'signal-journal',
        title: 'Siqnal jurnalı (server)',
        badge: 'SİQNAL JURNALI (SERVER)',
        body: [
          { p: 'Serverin yadda saxladığı bütün keçmiş siqnallar — giriş, stop və TP qiymətləri ilə. "yalnız cari parametrlərlə" işarəlidirsə, yalnız sizin hazırkı ayarlarınızla yaranan siqnallar göstərilir.' },
          { p: '"Daha çox" — köhnə siqnallar, "Yenilə" — siyahını yenidən yüklə. "gec" işarəsi siqnalın bağlantı kəsilən zaman yarandığını bildirir.' },
          { tip: 'Yeni başlayanda boş ola bilər — siqnallar yarandıqca dolur.' },
        ],
      },
      {
        id: 'email-alerts',
        title: 'Email bildirişləri',
        badge: 'EMAIL BİLDİRİŞLƏRİ',
        body: [
          { p: 'Siqnal yaranan kimi emailinizə məktub gəlir — sayt bağlı olsa belə.' },
          {
            steps: [
              'Panelin ən yuxarısındakı siyahıdan zaman aralığını seçin (məsələn 15m).',
              'Siqnal növlərini işarələyin (Early/Confirmed, Long/Short).',
              'Minimum skoru yazın (məsələn 70 — daha zəif siqnallar göndərilmir).',
              '"… üçün aktiv et" düyməsini basın.',
            ],
          },
          { p: 'Siyahıdakı abunəliyi "dayandır" ilə müvəqqəti saxlaya, "sil" ilə silə bilərsiniz.' },
          { warn: 'Email ünvanınız təsdiqlənmiş olmalıdır. Ən çox 5 abunəlik, saatda ən çox 20 məktub. Abunəlik yaratdığınız andakı parametrlərlə işləyir — parametrləri dəyişsəniz yeni abunəlik yaradın. Məktub gəlmirsə spam qovluğunu yoxlayın.' },
        ],
      },
      {
        id: 'strategy-tester',
        title: 'Strategy Tester',
        badge: 'STRATEGY TESTER',
        body: [
          { p: 'Sistemin keçmişdə hazırkı ayarlarla necə nəticə verdiyini göstərir.' },
          {
            list: [
              ['Win Rate', 'qazanclı əməliyyatların faizi.'],
              ['Net Profit', 'komissiya çıxılmaqla xalis nəticə.'],
              ['Profit Factor', 'qazanc / zərər. 1-dən böyükdürsə mənfəətli, kiçikdirsə zərərli.'],
              ['Max Drawdown', 'ən böyük ardıcıl geriləmə.'],
              ['In-sample / Out-of-sample', 'nəticənin zamanla sabit olub-olmadığını yoxlamaq üçün dövrün iki hissəsi.'],
            ],
          },
          { p: 'Düymələr: "Bütün TF-lərdə test et" — eyni coin fərqli intervallarda; "Bütün aktivlərdə" — eyni ayarlarla bütün coin-lər.' },
          { p: '"Server backtest" (bölmənin aşağısı): daha uzun tarixçə (2 000–20 000 şam). Sayı seçin → "başla" → bir neçə saniyəyə nəticə. "Son işlər" siyahısından köhnə testlərə baxa bilərsiniz.' },
          { warn: 'Əməliyyat sayı 30-dan azdırsa nəticə statistik olaraq etibarlı deyil. Keçmiş nəticə gələcəyə zəmanət vermir.' },
        ],
      },
      {
        id: 'settings',
        title: 'Parametrlər',
        badge: 'PARAMETRLƏR',
        body: [
          { p: 'Sistemi özünüzə uyğunlaşdırmaq üçün. Ayarlar hesabınızda saxlanılır və bütün cihazlarda eyni olur.' },
          {
            list: [
              ['Execution mode', 'Aggressive / Balanced / Conservative — hazır ayar dəstləri.'],
              ['Min siqnal balı', 'yüksək dəyər — daha az, amma daha güclü siqnal.'],
              ['Strategiya, Signal mode', 'hansı növ siqnalların axtarılacağı (trend, geri dönüş, sıçrayış; yalnız Long / Short və s.).'],
              ['ATR vuruğu, TP (R), Min R:R', 'stop məsafəsi və hədəflər. Əmin deyilsinizsə dəyişməyin.'],
              ['Partial TP, break-even, Trailing stop', 'mövqenin hissə-hissə bağlanması və stopun avtomatik çəkilməsi.'],
              ['Balans, Risk / əməliyyat, Leverage, Komissiya', 'mövqe ölçüsünün düzgün hesablanması üçün öz rəqəmlərinizi yazın.'],
              ['Xəbər filtri', 'mühüm xəbərdən əvvəl aktiv edin — bütün yeni siqnallar bloklanır (xəbərlər avtomatik aşkarlanmır).'],
              ['Alert-lər aktiv, Brauzer bildirişi', 'səhifə açıq olanda xəbərdarlıqlar və ekran bildirişi.'],
              ['Panel mövqeyi, Kompakt görünüş, Siqnalları qrafikdə göstər', 'görünüş ayarları.'],
            ],
          },
          { tip: 'Hər şeyi sıfırdan başlamaq üçün Execution mode-da "Balanced" seçmək kifayətdir.' },
        ],
      },
    ],
  },
  {
    id: 'ai',
    title: 'AI analiz',
    intro: 'Coin səhifəsindəki ikinci tab. Coin üzrə ümumi qiymətləndirmə və onun səbəbləri.',
    items: [
      {
        id: 'ai-summary',
        title: 'AI analiz',
        badge: 'AI ANALİZ',
        body: [{ p: 'Coin üzrə ümumi qərar — ALIŞ, SATIŞ və ya NEYTRAL — və qısa izah mətni.' }],
      },
      {
        id: 'notable-voices',
        title: 'Tanınan fikirlər',
        badge: 'TANINAN FİKİRLƏR',
        body: [{ p: 'Bu coin haqqında tanınmış şəxslərin və mənbələrin fikirləri — bazardakı əhval-ruhiyyəni anlamaq üçün.' }],
      },
      {
        id: 'ai-scores',
        title: 'Skorlar',
        badge: 'SKORLAR',
        body: [
          {
            list: [
              ['Bullish skor', 'yüksəliş tərəfinin gücü.'],
              ['Bearish skor', 'eniş tərəfinin gücü.'],
              ['Trend gücü', 'trendin nə qədər güclü olduğu (faizlə).'],
            ],
          },
        ],
      },
      {
        id: 'confidence',
        title: 'Confidence skor',
        badge: 'CONFIDENCE SKOR',
        body: [
          { p: 'Sistemin göstərilən istiqamətə nə qədər əmin olduğu: 70%+ (yaşıl) — güclü, 50–70% (sarı) — orta, 50%-dən aşağı — zəif.' },
          { p: 'Altında səbəblər, həcm vəziyyəti və sentiment (bazar əhvalı) yazılır.' },
        ],
      },
      {
        id: 'flip-risk',
        title: 'Flip riski',
        badge: 'FLIP RİSKİ',
        body: [
          { p: 'Trendin tərsinə dönmə riski. "MTF uyğunluq" fərqli intervalların eyni istiqamətdə olub-olmadığını göstərir: uyğun — yaxşı, ziddiyyət — riskli. Mötərizədə 1m/5m/15m/30m/1h/4h üzrə istiqamətlər.' },
          { warn: 'Qırmızı xəbərdarlıq qutusu çıxıbsa dönmə riski yüksəkdir — yeni girişdə ehtiyatlı olun.' },
        ],
      },
      {
        id: 'signal-reasons',
        title: 'Siqnal səbəbləri',
        badge: 'SİQNAL SƏBƏBLƏRİ',
        body: [{ p: 'Analizin hansı faktorlara əsaslandığının siyahısı.' }],
      },
      {
        id: 'indicator-summary',
        title: 'İndikator xülasəsi',
        badge: 'İNDİKATOR XÜLASƏSİ',
        body: [{ p: 'Əsas indikatorların dəyərləri. Yaşıl nöqtə — müsbət, qırmızı — mənfi, boz — neytral.' }],
      },
    ],
  },
  {
    id: 'faq',
    title: 'Tez-tez verilən suallar',
    items: [
      {
        id: 'faq-browser',
        title: 'Niyə "SERVER" yox, "BRAUZER" yazılıb?',
        body: [{ p: 'FAST rejim seçilibsə, coin kripto deyilsə və ya server müvəqqəti əlçatmazdırsa hesablama cihazınızda aparılır. Nəticələr yenə işləyir. SAFE rejimə keçin və ya bir az gözləyin.' }],
      },
      {
        id: 'faq-signal-gone',
        title: 'Siqnal görünürdü, sonra itdi',
        body: [{ p: 'Çox güman FAST rejimdəsiniz — orada siqnal şam bağlanana qədər ilkindir. SAFE rejimdə təsdiqlənmiş siqnal sonradan dəyişmir.' }],
      },
      {
        id: 'faq-no-email',
        title: 'Email gəlmir',
        body: [
          {
            list: [
              'Email ünvanınız təsdiqlənibmi?',
              'Abunəlik "dayandır" vəziyyətində deyil ki?',
              'Minimum skor çox yüksək deyil ki? Siqnal sadəcə hələ yaranmamış ola bilər.',
              'Spam qovluğunu yoxlayın.',
            ],
          },
        ],
      },
      {
        id: 'faq-devices',
        title: 'Başqa cihazda ayarlarım eynidirmi?',
        body: [{ p: 'Bəli — eyni hesabla daxil olsanız parametrlər avtomatik eyni olur. Parametrlər bölməsində "Hesabınızda saxlanılıb" yazısı bunu təsdiqləyir.' }],
      },
    ],
  },
];

function normalize(s: string): string {
  return s.toLocaleLowerCase('az');
}

function blockText(b: Block): string {
  if ('p' in b) return b.p;
  if ('tip' in b) return b.tip;
  if ('warn' in b) return b.warn;
  if ('steps' in b) return b.steps.join(' ');
  if ('table' in b) return [...b.table.head, ...b.table.rows.flat()].join(' ');
  return b.list.map(x => (Array.isArray(x) ? x.join(' ') : x)).join(' ');
}

function BlockView({ b }: { b: Block }) {
  if ('p' in b) return <p className="text-sm leading-relaxed" style={{ color: 'var(--text)' }}>{b.p}</p>;
  if ('tip' in b || 'warn' in b) {
    const warn = 'warn' in b;
    return (
      <div className="rounded-lg px-3 py-2 text-sm leading-relaxed" style={{
        background: warn ? 'rgba(243,165,47,.08)' : 'rgba(38,166,154,.08)',
        border: `1px solid ${warn ? 'rgba(243,165,47,.3)' : 'rgba(38,166,154,.3)'}`,
        color: 'var(--text)',
      }}>
        <b style={{ color: warn ? '#f3a52f' : '#26a69a' }}>{warn ? 'Diqqət: ' : 'Məsləhət: '}</b>
        {warn ? (b as { warn: string }).warn : (b as { tip: string }).tip}
      </div>
    );
  }
  if ('table' in b) {
    return (
      <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--border)' }}>
        <table className="w-full text-sm" style={{ color: 'var(--text)' }}>
          <thead>
            <tr style={{ background: 'var(--elevated)' }}>
              {b.table.head.map((h, i) => (
                <th key={i} className="text-left px-3 py-2 text-xs font-semibold" style={{ color: 'var(--dim)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.table.rows.map((r, i) => (
              <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                {r.map((c, j) => (
                  <td key={j} className={`px-3 py-2 align-top leading-relaxed ${j === 0 ? 'font-semibold whitespace-nowrap' : ''}`}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if ('steps' in b) {
    return (
      <ol className="space-y-1.5 text-sm" style={{ color: 'var(--text)' }}>
        {b.steps.map((s, i) => (
          <li key={i} className="flex gap-2">
            <span className="shrink-0 w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center"
              style={{ background: 'var(--accent)', color: '#fff' }}>{i + 1}</span>
            <span className="leading-relaxed">{s}</span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ul className="space-y-1.5 text-sm" style={{ color: 'var(--text)' }}>
      {b.list.map((x, i) => (
        <li key={i} className="flex gap-2 leading-relaxed">
          <span style={{ color: 'var(--dim)' }}>•</span>
          {Array.isArray(x) ? <span><b>{x[0]}</b> — {x[1]}</span> : <span>{x}</span>}
        </li>
      ))}
    </ul>
  );
}

export function GuidePage() {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return GUIDE;
    return GUIDE
      .map(g => ({
        ...g,
        items: g.items.filter(it => normalize([it.title, it.badge ?? '', ...it.body.map(blockText)].join(' ')).includes(q)),
      }))
      .filter(g => g.items.length > 0);
  }, [query]);

  // /guide#email-alerts kimi keçidlər — səhifə açılanda həmin bölməyə sürüşdür
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    return () => clearTimeout(t);
  }, []);

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', `#${id}`);
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--bg)' }}>
      <Header />
      <div className="flex-1 px-4 py-6 max-w-[1200px] mx-auto w-full">
        <section className="rounded-2xl border px-5 py-6 mb-6" style={{
          background: 'linear-gradient(165deg, var(--surface) 0%, var(--bg) 72%)', borderColor: 'var(--border)',
        }}>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>İstifadə bələdçisi</h1>
          <p className="text-sm mt-1.5 max-w-2xl" style={{ color: 'var(--muted)' }}>
            Coin səhifəsindəki "Qərar mühərriki" və "AI analiz" tablarının hər bölməsi sadə dillə.
            Bölməni tapmaq üçün axtarışdan istifadə edin.
          </p>
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Axtar: məsələn email, stop loss, backtest…"
            className="mt-4 w-full max-w-md rounded-lg border px-3 py-2 text-sm outline-none"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          />
        </section>

        <div className="flex gap-6">
          <nav className="hidden lg:block w-60 shrink-0">
            <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-1">
              {filtered.map(g => (
                <div key={g.id} className="mb-3">
                  <a href={`#${g.id}`} onClick={go(g.id)} className="block text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--muted)' }}>
                    {g.title}
                  </a>
                  {g.items.map(it => (
                    <a key={it.id} href={`#${it.id}`} onClick={go(it.id)}
                      className="block text-sm py-0.5 pl-2 rounded row-hover" style={{ color: 'var(--text)' }}>
                      {it.title}
                    </a>
                  ))}
                </div>
              ))}
            </div>
          </nav>

          <main className="flex-1 min-w-0 space-y-8">
            {filtered.length === 0 && (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>"{query}" üzrə heç nə tapılmadı.</p>
            )}
            {filtered.map(g => (
              <section key={g.id} id={g.id} className="scroll-mt-20">
                <h2 className="text-lg font-bold mb-1" style={{ color: 'var(--text)' }}>{g.title}</h2>
                {g.intro && <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>{g.intro}</p>}
                <div className="space-y-3">
                  {g.items.map(it => (
                    <article key={it.id} id={it.id} className="scroll-mt-20 rounded-xl border p-4"
                      style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
                      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                        <h3 className="text-base font-semibold" style={{ color: 'var(--text)' }}>{it.title}</h3>
                        {it.badge && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide rounded px-2 py-0.5"
                            style={{ background: 'var(--elevated)', color: 'var(--muted)' }}>
                            saytda: {it.badge}
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {it.body.map((b, i) => <BlockView key={i} b={b} />)}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}

            <p className="text-xs pb-8" style={{ color: 'var(--dim)' }}>
              Bu alət maliyyə məsləhəti deyil. Qərarı həmişə özünüz verin və riskinizi idarə edin.{' '}
              <Link href="/"><span className="underline cursor-pointer">Bazarlara qayıt</span></Link>
            </p>
          </main>
        </div>
      </div>
    </div>
  );
}
