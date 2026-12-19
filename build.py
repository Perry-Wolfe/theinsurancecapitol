"""Generates the static pages for theinsurancecapitol.com.

Run: python3 build.py
Output: ./site (what gets deployed)
"""
import os, shutil
from html import escape
from applications import APPLICATIONS, INTAKE_URL, TRUCKING_APP, render_application, render_form, render_index

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
OUT = os.path.join(ROOT, 'site')

SITE = 'https://www.theinsurancecapitol.com'
PHONE = '915-760-4411'
PHONE_HREF = 'tel:+19157604411'
FAX = '915-581-3900'
ADDRESS = '6354 N Mesa St, El Paso, TX 79912'
MAPS = 'https://maps.app.goo.gl/CQRWaQi2WgZJBfut5'
RUNTORQUE = 'https://runtorque.ai'
NOTARY_APP = '/notary/app/'

NAV = [
    ('index.html', '/', 'Home'),
    ('auto.html', '/auto', 'Auto'),
    ('home-insurance.html', '/home-insurance', 'Home &amp; renters'),
    ('commercial.html', '/commercial', 'Commercial'),
    ('trucking.html', '/trucking', 'Trucking'),
    ('notary.html', '/notary', 'Notary &amp; bonds'),
    ('dealers.html', '/dealers', 'Dealers'),
    ('customer-service.html', '/customer-service', 'Customer service'),
    ('contact.html', '/contact', 'Contact'),
]

LOGO = '<img src="/logo.png" alt="Insurance Capitol" width="244" height="245">'


def header(active):
    links = []
    for file, path, label in NAV[1:]:
        current = ' aria-current="page"' if file == active else ''
        links.append(f'<a href="{path}"{current}>{label}</a>')
    links.append(f'<a class="call" href="{PHONE_HREF}">Call {PHONE}</a>')
    return f'''<a class="skip" href="#main">Skip to content</a>
<div class="utility"><div class="wrap"><span>Independent insurance. Personal attention.</span><span>Texas · New Mexico · California <span class="utility-language">/ Hablamos español</span></span></div></div>
<header class="top">
  <div class="wrap">
    <a class="brand" href="/">{LOGO.replace("/logo.png", "/logo-mark.png")}<div><b>Insurance<span>Capitol</span></b></div></a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="nav">Menu</button>
    <nav class="nav" id="nav" aria-label="Main">{''.join(links)}</nav>
  </div>
</header>'''


FOOTER = f'''<footer class="foot">
  <div class="wrap">
    <div class="cols">
      <div>
        <a class="footer-logo" href="/">{LOGO}</a>
        <address class="addr">{ADDRESS}<br><a href="{PHONE_HREF}">{PHONE}</a><br>Fax {FAX}</address>
        <p class="foot-note">Hablamos español.</p>
      </div>
      <div>
        <h3>Insurance</h3>
        <ul><li><a href="/auto">Auto</a></li><li><a href="/home-insurance">Home and renters</a></li><li><a href="/commercial">Commercial</a></li><li><a href="/trucking">Commercial trucking</a></li><li><a href="/apply">Start an application</a></li></ul>
      </div>
      <div>
        <h3>Notary &amp; bonds</h3>
        <ul><li><a href="/notary">Online notary</a></li><li><a href="/notary#bonds">Surety bonds</a></li><li><a href="/notary#notaries">Notarize with us</a></li><li><a href="{NOTARY_APP}">Sign in</a></li></ul>
      </div>
      <div>
        <h3>Help</h3>
        <ul><li><a href="/customer-service">Customer service</a></li><li><a href="/contact">Contact</a></li><li><a href="/privacy">Privacy</a></li></ul>
      </div>
      <div>
        <h3>Partners</h3>
        <ul><li><a href="/dealers">For dealerships</a></li><li><a href="{RUNTORQUE}" rel="noopener">RunTorque</a></li></ul>
      </div>
    </div>
    <div class="legal">
      <p>Insurance Capitol is a d/b/a of Mesa Motors LLC, a Texas general lines agency, property and casualty, license 3216657 (NPN 21285254). Perry T. Wolfe, licensed producer: Texas 3186385, New Mexico 21216112, California 4442693. In California the agency does business as Insurance Capitol Services.</p>
      <p>Coverage is underwritten by the carrier named on your policy and is subject to that carrier's eligibility, underwriting and terms. Quotes are estimates until a carrier issues the policy. Insurance Capitol is the agency of record on policies quoted or bound through the RunTorque platform; RunTorque (Torque.ai Incorporated) is a software platform and does not sell insurance.</p>
      <p>&copy; <span data-year>2026</span> Mesa Motors LLC d/b/a Insurance Capitol. All rights reserved.</p>
    </div>
  </div>
</footer>
<script src="/site.js" defer></script>'''


def page(file, title, description, body, active=None, path=None):
    canonical = SITE + (path if path is not None else '/' + file[:-len('.html')])
    if file == 'index.html':
        canonical = SITE + '/'
    html = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)}</title>
<meta name="description" content="{escape(description, quote=True)}">
<link rel="canonical" href="{canonical}">
<link rel="icon" href="/logo-mark.png" type="image/png">
<meta property="og:title" content="{escape(title, quote=True)}">
<meta property="og:description" content="{escape(description, quote=True)}">
<meta property="og:type" content="website">
<meta property="og:url" content="{canonical}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
<meta name="theme-color" content="#071b3e">
{'<meta name="robots" content="noindex">' if file in ('404.html', 'thank-you.html') else ''}
</head>
<body>
{header(active or file)}
<main id="main">
{body}
</main>
{FOOTER}
</body>
</html>
'''
    target = os.path.join(OUT, file)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, 'w') as f:
        f.write(html)


QUOTE_FORM = f'''<aside class="quote-card" id="quote" aria-labelledby="quote-title">
  <header>
    <h2 id="quote-title">Request a quote</h2>
    <p>Tell us what you need. Our team will help you compare available coverage.</p>
  </header>
  <form name="application-quote" method="POST" action="{INTAKE_URL}" enctype="multipart/form-data" data-intake data-success="/thank-you">
    <input type="hidden" name="form-name" value="application-quote">
    <p class="hidden" aria-hidden="true"><label>Company <input name="company" tabindex="-1" autocomplete="off"></label></p>
    <fieldset class="choices">
      <legend>What do you need covered? <span class="hint">Select all that apply</span></legend>
      <div class="chips">
        <label><input type="checkbox" name="coverage" value="Auto"> Auto</label>
        <label><input type="checkbox" name="coverage" value="SR-22"> SR-22</label>
        <label><input type="checkbox" name="coverage" value="Home or renters"> Home or renters</label>
        <label><input type="checkbox" name="coverage" value="Commercial"> Commercial</label>
      </div>
    </fieldset>
    <fieldset class="commercial-extra js-hidden" data-show-when="Commercial">
      <legend>About the business</legend>
      <div class="field"><label for="q-btype">What does your business do?</label>
        <select id="q-btype" name="business-type" required>
          <option value="">Choose one</option>
          <option>Trucking (semis or trucks hauling for hire)</option>
          <option>Contractor or construction</option>
          <option>Landscaping or lawn care</option>
          <option>Restaurant, food truck or catering</option>
          <option>Delivery or courier</option>
          <option>Retail store</option>
          <option>Auto dealer or repair shop</option>
          <option>Cleaning or janitorial</option>
          <option>Professional office</option>
          <option>Other</option>
        </select>
      </div>
      <div class="field js-hidden" data-show-if="business-type=Other"><label for="q-bother">Type of business</label><input id="q-bother" name="business-type-other" required></div>
      <div class="field"><label for="q-business">Business name</label><input id="q-business" name="business-name" autocomplete="organization"></div>
      <div class="row-2">
        <div class="field"><label for="q-units">Number of vehicles</label><input id="q-units" name="vehicle-count" inputmode="numeric"></div>
        <div class="field"><label for="q-vtype">Vehicle types</label><input id="q-vtype" name="vehicle-types" placeholder="Pickups, box trucks, tractors"></div>
      </div>
      <div class="row-2">
        <div class="field"><label for="q-dot">USDOT number <span class="hint">(if any)</span></label><input id="q-dot" name="usdot" inputmode="numeric"></div>
        <div class="field"><label for="q-renew">Current policy renews</label><input id="q-renew" name="prior-expiration" type="date"></div>
      </div>
      <p class="consent">For the fastest commercial quote, use the full <a href="/apply/commercial-auto">commercial auto</a> or <a href="/apply/trucking">trucking</a> application with VINs and drivers.</p>
    </fieldset>
    <div class="row-2">
      <div class="field"><label for="q-name">Full name</label><input id="q-name" name="name" autocomplete="name" required></div>
      <div class="field"><label for="q-phone">Mobile phone</label><input id="q-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required></div>
    </div>
    <div class="row-2">
      <div class="field"><label for="q-zip">ZIP code</label><input id="q-zip" name="zip" inputmode="numeric" autocomplete="postal-code" pattern="[0-9]{{5}}" title="Five digit ZIP code" required></div>
      <div class="field"><label for="q-lang">Preferred language</label><select id="q-lang" name="language"><option>English</option><option>Español</option></select></div>
    </div>
    <div class="row-2">
      <div class="field"><label for="q-email">Email <span class="hint">(optional)</span></label><input id="q-email" name="email" type="email" autocomplete="email"></div>
      <div class="field"><label for="q-method">Contact preference</label><select id="q-method" name="contact-preference"><option>Phone call</option><option>Text message</option><option>Email</option></select></div>
    </div>
    <div class="field">
      <label for="q-notes">Anything we should know? <span class="hint">(vehicle, current carrier, dealership, lienholder)</span></label>
      <textarea id="q-notes" name="notes" rows="3"></textarea>
    </div>
    <p class="form-status" role="status" aria-live="polite"></p>
    <button class="btn btn-accent btn-block" type="submit">Send quote request</button>
    <p class="consent">By sending this request you agree that Insurance Capitol may call or text you at the number provided about your quote. Message and data rates may apply. Reply STOP to opt out of texts. We do not sell your information. <a href="/privacy">Privacy policy</a>.</p>
    <p class="consent">Ready to give us everything at once? <a href="/apply">Start a full application</a>.</p>
  </form>
  <div class="quote-trucking" data-trucking hidden>
    <p class="trucking-note">Trucking carriers need your authority, equipment and drivers to quote. Fill in the trucking application below and we can quote you on the first try. What you already entered is filled in for you.</p>
    <button type="button" class="btn btn-outline btn-sm" data-trucking-back>Back to the quick quote</button>
    {render_form(TRUCKING_APP)}
  </div>
</aside>'''


def license_band():
    return '''<section class="license" aria-labelledby="lic-title">
  <div class="wrap">
    <div>
      <h2 id="lic-title">Licensed in Texas, New Mexico and California</h2>
      <p>Licensing information for our customers and business partners.</p>
    </div>
    <dl>
      <div><dt>Texas general lines agency, P&amp;C</dt><dd>3216657<small>Mesa Motors LLC d/b/a Insurance Capitol, NPN 21285254</small></dd></div>
      <div><dt>Texas producer, P&amp;C</dt><dd>3186385<small>Perry T. Wolfe, NPN 21216112</small></dd></div>
      <div><dt>New Mexico and California producer</dt><dd>21216112 / 4442693<small>Casualty and property</small></dd></div>
    </dl>
  </div>
</section>'''


CTA = f'''<section class="cta">
  <div class="wrap">
    <h2>Ready when you are.</h2>
    <div class="actions">
      <a class="btn btn-primary" href="/#quote">Request a quote</a>
      <a class="btn btn-outline" href="{PHONE_HREF}">Call {PHONE}</a>
    </div>
  </div>
</section>'''


# ---------------------------------------------------------------- pages

INDEX = f'''<section class="hero"><div class="wrap">
  <div class="hero-copy">
    <p class="eyebrow">INSURANCE, WITH YOUR LIFE IN MIND</p>
    <h1>Great coverage.<br>Better <span>possibilities.</span></h1>
    <p class="lead">Insurance, bonds and notary, all in one place. Your car, your home, your business, plus the bonds and notarized documents that go with them, from an independent agency that puts you first.</p>
    <div class="hero-actions"><a class="btn btn-accent" href="#quote">Find my coverage</a><a class="text-link" href="{PHONE_HREF}">Talk to our team</a></div>
    <div class="hero-proof"><div><strong>More choice</strong><span>Multiple insurance markets</span></div><div><strong>One stop</strong><span>Insurance, bonds &amp; notary</span></div><div><strong>Real people</strong><span>English &amp; español</span></div></div>
    <div class="local-image"><img src="/el-paso.webp" alt="El Paso skyline and mountains at sunset" width="469" height="157"><div><span>ROOTED IN EL PASO</span><strong>Here for what’s next.</strong></div></div>
  </div>{QUOTE_FORM}
</div></section>
<section class="carrier-strip"><div class="wrap"><p class="eyebrow">CHOICE THROUGH OUR INSURANCE MARKETS</p><ul class="carriers"><li>Progressive</li><li>Travelers</li><li>The General</li><li>Paramount</li><li>BHHC</li><li>TAPCO</li></ul><p class="small">Availability varies by state, coverage and underwriting requirements.</p></div></section>
<section class="section"><div class="wrap"><div class="section-head"><p class="eyebrow">COVERAGE FOR EVERY CHAPTER</p><h2>Protect what moves you.</h2><p>Explore your options. We’ll help you make sense of the details.</p></div>
<div class="grid-3 grid-4">
<a class="coverage-card" href="/auto"><span class="card-number">01 / ON THE ROAD</span><h3>Auto insurance</h3><p>Everyday driving, financed vehicles and SR-22 filings. Find options for your situation.</p><span class="card-link">Explore auto coverage</span></a>
<a class="coverage-card" href="/home-insurance"><span class="card-number">02 / AT HOME</span><h3>Home &amp; renters</h3><p>From your first apartment to your next home. Protect your space and what’s inside.</p><span class="card-link">Explore home coverage</span></a>
<a class="coverage-card" href="/commercial"><span class="card-number">03 / IN BUSINESS</span><h3>Commercial</h3><p>Vehicles, operations and dealership inventory. Coverage built around how you work.</p><span class="card-link">Explore business coverage</span></a>
<a class="coverage-card" href="/trucking"><span class="card-number">04 / ON THE HIGHWAY</span><h3>Commercial trucking</h3><p>Liability, cargo, physical damage and federal filings for motor carriers and owner-operators.</p><span class="card-link">Explore trucking coverage</span></a>
</div></div></section>
<section class="section one-stop"><div class="wrap grid-2"><div><p class="eyebrow">INSURANCE, BONDS AND NOTARY</p><h2>All in one place.</h2><p class="lead">The policy, the bond and the notarized paperwork usually mean three different offices. Here it is one account, one team and one login.</p><a class="btn btn-accent" href="/notary">Explore notary &amp; bonds</a></div><ul class="one-stop-list"><li><h3>Insurance</h3><p>Personal, commercial and trucking coverage from multiple markets.</p></li><li><h3>Surety bonds</h3><p>License and permit, contract, notary and certificate of title bonds.</p></li><li><h3>Online notary</h3><p>Upload, verify your identity and sign with a commissioned notary on video, from anywhere.</p></li></ul></div></section>
<section class="section dealer-feature"><div class="wrap grid-2"><div><p class="eyebrow">FOR DEALERSHIPS</p><h2>A smoother road<br>from approval to delivery.</h2><p class="lead">Connect the insurance step to your deal through RunTorque, with Insurance Capitol providing licensed insurance support.</p><a class="btn btn-accent" href="/dealers">Discover dealership support</a></div><ol class="steps"><li><h3>Share the details</h3><p>With customer consent, send the vehicle and driver information.</p></li><li><h3>Compare coverage</h3><p>Our team reviews available markets and prepares options.</p></li><li><h3>Get proof of insurance</h3><p>Once coverage is bound, documentation goes to the customer, dealer and lender.</p></li></ol></div></section>
{license_band()}
<section class="section"><div class="wrap faq"><div><p class="eyebrow">A LITTLE CLARITY</p><h2>Good questions.<br>Clear answers.</h2><p>Need something more specific? <a href="/contact">Talk to our team.</a></p></div><div>
<details><summary>Can you help if I have no prior insurance?</summary><p>We can explore carriers that consider drivers without prior coverage. Eligibility and pricing depend on your details and the carrier.</p></details>
<details><summary>Can you send proof to my dealer or lender?</summary><p>Yes. Once your policy is bound, we can provide proof of insurance and help confirm the lienholder information.</p></details>
<details><summary>Does requesting a quote start my coverage?</summary><p>No. A request does not bind, change or cancel coverage. Coverage begins only after the carrier confirms issuance and the effective date.</p></details>
<details><summary>¿Puedo recibir ayuda en español?</summary><p>Sí. Selecciona Español en el formulario o llama a nuestro equipo. Te ayudamos a entender tus opciones de cobertura.</p></details>
</div></div></section>{CTA}'''

AUTO = f'''<section class="page-head"><div class="wrap"><h1>Auto insurance</h1><p>Texas, New Mexico and California. Explore coverage and payment options for your driving situation.</p></div></section>
<section class="section">
  <div class="wrap grid-2">
    <div class="prose">
      <h2>Who we help</h2>
      <p>Most of our customers are buying or financing a vehicle and need coverage today. Many have been quoted high rates elsewhere or told no. We place policies for:</p>
      <ul>
        <li>Drivers with no prior insurance or a lapse in coverage</li>
        <li>SR-22 filings after a suspension, DWI or uninsured accident</li>
        <li>Drivers with a foreign license, matrícula consular or passport as identification</li>
        <li>Financed vehicles that require full coverage and a lienholder listed</li>
        <li>Young drivers, new residents, and drivers with tickets or accidents</li>
      </ul>
      <h2>What to have ready</h2>
      <ul>
        <li>Driver's license or other government ID for every driver in the household</li>
        <li>Vehicle identification number (VIN) or the year, make and model</li>
        <li>Garaging address</li>
        <li>Lienholder name if the vehicle is financed</li>
        <li>Current or prior insurance information, if any</li>
      </ul>
      <h2>Payments</h2>
      <p>Low down payment options are available from several carriers, with monthly, quarterly or paid-in-full plans. Payments are made directly to the carrier, by card, bank draft or in our office.</p>
      <h2>Ready to apply</h2>
      <p>The <a href="/apply/auto">auto application</a> collects every driver and vehicle in one pass so we can quote carriers without calling you back for details.</p>
    </div>
    <div>
      {QUOTE_FORM}
    </div>
  </div>
</section>
{license_band()}
{CTA}'''

HOME = f'''<section class="page-head"><div class="wrap"><h1>Home, renters and condo</h1><p>Protect the place you live and satisfy your mortgage lender, with one agent who also handles your auto.</p></div></section>
<section class="section">
  <div class="wrap grid-2">
    <div class="prose">
      <h2>Homeowners</h2>
      <p>Dwelling, other structures, personal property, loss of use and liability. We quote replacement cost coverage and review deductibles for wind and hail, which matter in West Texas.</p>
      <h2>Renters</h2>
      <p>Covers your belongings and your liability for a few dollars a month. Many landlords and apartment communities require it, and bundling with auto usually offsets the cost.</p>
      <h2>Condo</h2>
      <p>Coverage for the interior of your unit and your belongings, matched to what your association's master policy already covers.</p>
      <h2>Lender and closing requirements</h2>
      <p>If you are closing on a home, send us the lender's insurance requirements and the closing date. We deliver the evidence of insurance to your lender or title company before closing.</p>
      <h2>Ready to apply</h2>
      <p>The <a href="/apply/home">home application</a> asks for the property details carriers rate on, so the first quote we send is the real one.</p>
    </div>
    <div>{QUOTE_FORM}</div>
  </div>
</section>
{CTA}'''

COMMERCIAL = f'''<section class="page-head"><div class="wrap"><h1>Commercial insurance</h1><p>Commercial auto, general liability and garage coverage for small businesses, contractors and dealerships in Texas and New Mexico.</p></div></section>
<section class="section">
  <div class="wrap grid-2">
    <div class="prose">
      <h2>Commercial auto</h2>
      <p>Owned, hired and non-owned vehicles for contractors, delivery, landscaping, cleaning and other service businesses. Higher liability limits for contracts that require them.</p>
      <h2>General liability</h2>
      <p>Premises and operations coverage, with certificates of insurance issued to your customers or landlord on request.</p>
      <h2>Garage and dealer coverage</h2>
      <p>Garage liability, dealer open lot (physical damage on inventory), and dealer plates coverage for licensed dealers. We operate a dealership ourselves, so we know what the Texas DMV and your floorplan lender require.</p>
      <h2>Trucking</h2>
      <p>Tractors, semi trailers and for-hire operations are written on trucking programs with their own filings and limits. See <a href="/trucking">commercial trucking</a>.</p>
      <h2>How to get a commercial quote</h2>
      <p>Use the form with "Commercial" selected for a quick callback, or go straight to the <a href="/apply/commercial-auto">commercial auto application</a> or <a href="/apply/general-liability">general liability application</a> and we will rate it the same business day.</p>
    </div>
    <div>{QUOTE_FORM}</div>
  </div>
</section>
{CTA}'''

TRUCKING = f'''<section class="page-head"><div class="wrap"><h1>Commercial trucking insurance</h1><p>Liability, cargo, physical damage and the filings that keep your authority active. For motor carriers, owner-operators and new ventures based in Texas and New Mexico.</p></div></section>
<section class="section">
  <div class="wrap grid-2">
    <div class="prose">
      <h2>Coverages we place</h2>
      <ul>
        <li><strong>Auto liability</strong> at $750,000 or $1,000,000, with the MCS-90 endorsement and BMC-91X filing for interstate authority and Form E for intrastate.</li>
        <li><strong>Motor truck cargo</strong> for the freight you haul, including reefer breakdown and debris removal where needed.</li>
        <li><strong>Physical damage</strong> on tractors and trailers, with the lienholder listed.</li>
        <li><strong>General liability</strong> for loading, unloading and premises exposure that shippers and brokers ask for.</li>
        <li><strong>Non-trucking liability and bobtail</strong> for owner-operators leased to a carrier.</li>
        <li><strong>Trailer interchange</strong> and <strong>occupational accident</strong> when your contracts require them.</li>
      </ul>
      <h2>Who we write</h2>
      <ul>
        <li>New ventures with authority pending or under one year</li>
        <li>Owner-operators with one to five units, leased on or running their own authority</li>
        <li>Small fleets in general freight, flatbed, reefer, auto hauling, dump and hot shot</li>
        <li>Border and cross-dock operations in El Paso and Santa Teresa</li>
      </ul>
      <h2>What carriers will ask for</h2>
      <p>USDOT and MC numbers, the equipment list with VINs and values, every driver's CDL and date of birth, three years of loss runs if you have been insured, and your radius and commodities. The <a href="/apply/trucking">trucking application</a> collects all of it in one pass.</p>
      <p>Carriers run MVRs on every listed driver and check your FMCSA safety record. Tell us about violations up front; it changes which market we approach, not whether we can help.</p>
    </div>
    <div>
      <div class="quote-card">
        <header><h2>Start your trucking application</h2><p>About 15 minutes. Have your USDOT number, VINs and driver CDLs ready.</p></header>
        <div class="app-cta">
          <a class="btn btn-accent btn-block" href="/apply/trucking">Open the application</a>
          <p class="small">Or call <a href="{PHONE_HREF}">{PHONE}</a> and we will take it over the phone.</p>
        </div>
      </div>
      <div class="notice mt-md">
        <strong>Filings.</strong> Federal filings (BMC-91X, MCS-90) are made by the carrier after the policy is bound, usually within one business day. Plan for that when you schedule your authority activation or a shipper onboarding date.
      </div>
    </div>
  </div>
</section>
{license_band()}
{CTA}'''

DEALERS = f'''<section class="page-head"><div class="wrap"><h1>For dealerships</h1><p>Deliver cars with coverage already bound. Insurance Capitol is the licensed agency on the insurance step of the RunTorque platform.</p></div></section>
<section class="section">
  <div class="wrap">
    <div class="section-head">
      <h2>What changes at your F&amp;I desk</h2>
      <p>Every financed customer needs proof of coverage before delivery. Today that means the customer leaves to call around, or your F&amp;I manager spends an hour on the phone. With RunTorque the coverage step is part of the deal.</p>
    </div>
    <ol class="steps">
      <li><h3>Submit the deal on RunTorque</h3><p>Identity, income and vehicle are verified once. Lenders see a complete package.</p></li>
      <li><h3>Customer consents, we quote</h3><p>Approved deal fields move to Insurance Capitol. We review available carriers and coordinate binding after customer acceptance and carrier approval.</p></li>
      <li><h3>Proof returns to you and the lender</h3><p>ID card and binder are attached to the deal with the lienholder listed. Funding packages go out clean.</p></li>
    </ol>
  </div>
</section>
<section class="section alt">
  <div class="wrap grid-2">
    <div class="prose">
      <h2>Why dealers use it</h2>
      <ul>
        <li>Coordinate coverage before delivery, subject to carrier approval and payment.</li>
        <li>Fewer funding delays. Lenders receive proof with the lienholder already correct.</li>
        <li>Nonstandard customers get placed. We carry markets for SR-22, foreign ID and no prior coverage.</li>
        <li>Your customer stays in your showroom instead of walking out to shop insurance.</li>
      </ul>
      <h2>How to get started</h2>
      <p>Dealerships join the RunTorque network at <a href="{RUNTORQUE}" rel="noopener">runtorque.ai</a>. Insurance is included in the workflow for every participating store. If you are not on RunTorque yet and want insurance help for your deliveries in El Paso today, call us directly.</p>
      <p><a class="btn btn-primary" href="{RUNTORQUE}" rel="noopener">Visit RunTorque</a> <a class="btn btn-outline" href="{PHONE_HREF}">Call {PHONE}</a></p>
    </div>
    <div class="notice">
      <strong>For carriers and lenders.</strong> Insurance Capitol (Mesa Motors LLC) holds Texas general lines agency license 3216657, NPN 21285254. The platform is RunTorque, operated by Torque.ai Incorporated; the agency of record on every policy is Insurance Capitol. Appointment and integration inquiries: <a href="{PHONE_HREF}">{PHONE}</a> or the <a href="/contact">contact form</a>.
    </div>
  </div>
</section>
{license_band()}
{CTA}'''

SERVICE = f'''<section class="page-head"><div class="wrap"><h1>Customer service</h1><p>ID cards, payments, policy changes and claims. Our team can help you find the right next step.</p></div></section>
<section class="section">
  <div class="wrap contact-grid">
    <ul class="service-list">
      <li><h3>Proof of insurance or ID card</h3><p>Call or text {PHONE} with your name and vehicle. We send a copy to you, your dealer or your lender.</p></li>
      <li><h3>Make a payment</h3><p>Payments go directly to your carrier. Use the carrier's number below, or call us and we will take the payment with you on the line.</p></li>
      <li><h3>Add or remove a vehicle or driver</h3><p>Send the VIN or driver's license and the effective date you need. Most changes are issued the same day.</p></li>
      <li><h3>Lienholder or address change</h3><p>Tell us the new lender or address and we update the policy and resend proof to whoever needs it.</p></li>
      <li><h3>File a claim</h3><p>Report claims directly to your carrier using the numbers below so it is logged immediately. Then call us and we will stay on it with you.</p></li>
    </ul>
    <div>
      <h2>Carrier service and claims</h2>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Carrier service and claims numbers"><table class="plain">
        <thead><tr><th>Carrier</th><th>Customer service</th><th>Claims</th></tr></thead>
        <tbody>
          <tr><td>Progressive</td><td><a href="tel:+18007764737">800-776-4737</a></td><td><a href="tel:+18002744499">800-274-4499</a></td></tr>
          <tr><td>The General</td><td><a href="tel:+18443280306">844-328-0306</a></td><td><a href="tel:+18002801466">800-280-1466</a></td></tr>
          <tr><td>Travelers</td><td><a href="tel:+18885645043">888-564-5043</a></td><td><a href="tel:+18002524633">800-252-4633</a></td></tr>
        </tbody>
      </table></div>
      <p class="small mt-sm">Numbers are the carriers' published lines and may change. Your policy documents are the final word.</p>
      <div class="notice-green mt-md"><strong>Not sure who your carrier is?</strong> Call us at <a href="{PHONE_HREF}">{PHONE}</a>. We look it up by your name or VIN.</div>
    </div>
  </div>
</section>
{CTA}'''

CONTACT = f'''<section class="page-head"><div class="wrap"><h1>Contact</h1><p>Walk in, call, text or send a note. Hablamos español.</p></div></section>
<section class="section">
  <div class="wrap contact-grid">
    <div>
      <h2>Office</h2>
      <address class="addr">
        Insurance Capitol<br>{ADDRESS}<br>
        <a href="{MAPS}" rel="noopener">Open in Google Maps</a>
      </address>
      <h2 class="mt">Phone</h2>
      <p><a href="{PHONE_HREF}">{PHONE}</a> (call or text)<br>Fax {FAX}</p>
      <h2 class="mt">Hours</h2>
      <dl class="hours">
        <dt>Monday to Friday</dt><dd>9:00 am to 6:00 pm</dd>
        <dt>Saturday</dt><dd>10:00 am to 3:00 pm</dd>
        <dt>Sunday</dt><dd>Closed</dd>
      </dl>
      <p class="small mt-sm">Dealership deliveries outside these hours: call the office line and leave a message with the dealer name; we monitor it.</p>
    </div>
    <div class="quote-card">
      <header><h2>Send a message</h2><p>For quotes, use the quote form. For anything else, this reaches the office directly.</p></header>
      <form name="application-contact" method="POST" action="{INTAKE_URL}" enctype="multipart/form-data" data-intake data-success="/thank-you">
        <input type="hidden" name="form-name" value="application-contact">
        <p class="hidden" aria-hidden="true"><label>Company <input name="company" tabindex="-1" autocomplete="off"></label></p>
        <div class="row-2">
          <div class="field"><label for="c-name">Name</label><input id="c-name" name="name" autocomplete="name" required></div>
          <div class="field"><label for="c-phone">Phone</label><input id="c-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required></div>
        </div>
        <div class="field"><label for="c-email">Email <span class="hint">(optional)</span></label><input id="c-email" name="email" type="email" autocomplete="email"></div>
        <div class="field"><label for="c-topic">Topic</label>
          <select id="c-topic" name="topic">
            <option>Existing policy</option><option>Dealership partnership</option><option>Carrier appointment or integration</option><option>Other</option>
          </select>
        </div>
        <div class="field"><label for="c-msg">Message</label><textarea id="c-msg" name="message" rows="5" required></textarea></div>
        <p class="form-status" role="status" aria-live="polite"></p><button class="btn btn-primary btn-block" type="submit">Send message</button>
      </form>
    </div>
  </div>
</section>'''

THANKS = f'''<section class="section">
  <div class="wrap prose">
    <h1>Got it. We will be in touch.</h1>
    <p class="lead">Our team will review your request and follow up during business hours. If you need coverage right now, call <a href="{PHONE_HREF}">{PHONE}</a> and tell us you are at a dealership.</p>
    <p><a class="btn btn-primary" href="/">Back to the home page</a></p>
  </div>
</section>'''

PRIVACY = f'''<section class="page-head"><div class="wrap"><h1>Privacy</h1><p>How Insurance Capitol handles the information you give us.</p></div></section>
<section class="section"><div class="wrap prose">
  <h2>What we collect</h2>
  <p>When you request a quote or contact us, we collect what you enter: name, phone, ZIP code, language preference, and anything you write in the message. To quote a policy we will also ask for driver's license or other identification, date of birth, vehicle information and address. If you are a RunTorque dealership customer, the dealership shares vehicle, driver and financing details with us only after you consent on the platform.</p>
  <h2>How we use it</h2>
  <p>To prepare quotes, bind and service policies, communicate with you about them, and meet legal and carrier requirements. Information is shared with the insurance carriers we quote and with your lender or dealership when proof of insurance is required. We do not sell your information.</p>
  <h2>Texting</h2>
  <p>If you give us a mobile number we may call or text you about your quote or policy. Reply STOP to any text to opt out.</p>
  <h2>Website</h2>
  <p>Form submissions are processed by our hosting provider, Netlify, and delivered to our office. This site does not use advertising trackers.</p>
  <h2>Applications</h2>
  <p>Insurance applications ask for the information carriers rate on: dates of birth, Social Security numbers where you have one, driver's license or CDL numbers, vehicle identification numbers, lienholders and loss history, and let you attach a copy of a license, registration or loss runs. Applications are sent over an encrypted connection to our secure system operated on the RunTorque platform, where Social Security numbers are stored encrypted and documents are kept in private storage. They are used only to quote and place coverage. Do not include payment card numbers; we collect payment information directly with the carrier when a policy is issued.</p>
  <h2>Questions</h2>
  <p>Call <a href="{PHONE_HREF}">{PHONE}</a> or write to Insurance Capitol, {ADDRESS}.</p>
</div></section>'''

PRICE_MATCH = f'''<details class="price-match" id="price-match">
  <summary>Found a lower price? <span>We price match</span></summary>
  <p>If another agency quoted you less for the same bond or policy, tell us. We check our other markets and match it when we can, usually the same business day.</p>
  <form name="application-contact" method="POST" action="{INTAKE_URL}" enctype="multipart/form-data" data-intake data-success="/thank-you">
    <input type="hidden" name="form-name" value="application-contact">
    <input type="hidden" name="topic" value="Price match request">
    <p class="hidden" aria-hidden="true"><label>Company <input name="company" tabindex="-1" autocomplete="off"></label></p>
    <div class="row-2">
      <div class="field"><label for="pm-name">Name</label><input id="pm-name" name="name" autocomplete="name" required></div>
      <div class="field"><label for="pm-phone">Phone</label><input id="pm-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required></div>
    </div>
    <div class="field"><label for="pm-email">Email</label><input id="pm-email" name="email" type="email" autocomplete="email" required></div>
    <div class="row-2">
      <div class="field"><label for="pm-product">What was quoted</label>
        <select id="pm-product" name="product"><option>Surety bond</option><option>Notary bond</option><option>Auto insurance</option><option>Commercial or trucking insurance</option><option>Home or renters insurance</option><option>Other</option></select></div>
      <div class="field"><label for="pm-price">Their price</label><input id="pm-price" name="competitor-price" inputmode="decimal" placeholder="$" required></div>
    </div>
    <div class="field"><label for="pm-company">Who quoted it <span class="hint">(optional)</span></label><input id="pm-company" name="competitor"></div>
    <div class="field"><label for="pm-file">Their quote <span class="hint">(optional; PDF or photo, 4 MB)</span></label><input id="pm-file" name="documents" type="file" accept=".pdf,image/*"></div>
    <div class="field"><label for="pm-msg">Details</label><textarea id="pm-msg" name="message" rows="3" required placeholder="Bond type and amount, or coverage and term"></textarea></div>
    <p class="form-status" role="status" aria-live="polite"></p>
    <button class="btn btn-accent btn-block" type="submit">Ask for a price match</button>
  </form>
</details>'''

NOTARY = f"""<section class="notary-hero"><div class="wrap">
  <div>
    <p class="eyebrow">INSURANCE CAPITOL &amp; NOTARY</p>
    <h1>Your notary, bonds and insurance.<br><span>All here, online.</span></h1>
    <p class="lead">Upload your document, verify your identity in minutes and sign with a commissioned notary on live video. Your identity is checked before you pay a dollar, and you pay only when your document is notarized.</p>
    <div class="hero-actions"><a class="btn btn-accent" href="{NOTARY_APP}#/start">Notarize a document</a><a class="text-link" href="{NOTARY_APP}">Sign in</a></div>
  </div>
  <ol class="notary-flow" aria-label="How it works">
    <li><b>Upload</b><span>Add your PDF or a photo of each page.</span></li>
    <li><b>Verify</b><span>Photograph your ID and take a quick selfie. We match them automatically.</span></li>
    <li><b>Meet</b><span>A notary joins you on video with your document beside the camera.</span></li>
    <li><b>Sign</b><span>You both sign on screen. The notary adds the seal and certificate.</span></li>
    <li><b>Pay &amp; download</b><span>Pay once it is notarized, then download the finished document.</span></li>
  </ol>
</div></section>
<section class="section"><div class="wrap grid-3">
  <div class="coverage-card"><span class="card-number">WHAT YOU NEED</span><h3>A few minutes and a camera</h3><p>A valid government photo ID, a phone or computer with a camera and microphone, and the unsigned document.</p></div>
  <div class="coverage-card"><span class="card-number">WHAT IT COSTS</span><h3>$25 per document</h3><p>That covers one signer and the first notary seal. Each additional seal or additional signer on the same document is $10. Up to four people can sign together in one session. The price is shown before you upload, and nothing is charged until the document is notarized.</p></div>
  <div class="coverage-card"><span class="card-number">WHAT YOU GET</span><h3>A sealed, tamper-evident PDF</h3><p>Signed, sealed and certified by the notary, with the session recorded and kept as the law requires.</p></div>
</div></section>
<section class="section dealer-feature" id="bonds"><div class="wrap grid-2"><div><p class="eyebrow">SURETY BONDS</p><h2>The bond your license,<br>contract or title needs.</h2><p class="lead">We write surety bonds alongside your insurance, so contractors, truckers and dealers have one place to call.</p><a class="btn btn-accent" href="/contact">Request a bond quote</a>{PRICE_MATCH}</div><ul class="one-stop-list"><li><h3>License and permit bonds</h3><p>For contractors, dealers, freight brokers and other licensed businesses.</p></li><li><h3>Contract bonds</h3><p>Bid, performance, payment and maintenance bonds.</p></li><li><h3>Notary bonds</h3><p>The $10,000 bond every Texas notary commission requires.</p></li><li><h3>Certificate of title bonds</h3><p>For vehicles with a missing or defective title.</p></li></ul></div></section>
<section class="section" id="notaries"><div class="wrap grid-2"><div><p class="eyebrow">FOR NOTARIES</p><h2>Notarize with us.</h2><p class="lead">Commissioned online notaries can join the platform, take sessions when they choose and get paid for every completed notarization.</p></div><div class="prose"><ul><li>We verify the signer before the session reaches you, so your time goes to the signing.</li><li>The journal, recording and seal are handled for you on every notarization.</li><li>Earn $10 per notarization, plus $4 for each additional seal and $3 for each additional signer, paid to your bank through Stripe.</li><li>Set yourself available or away whenever you like.</li></ul><p><a class="btn btn-primary" href="{NOTARY_APP}#/notary/apply">Apply as a notary</a></p></div></div></section>
<section class="section"><div class="wrap faq"><div><p class="eyebrow">QUESTIONS</p><h2>Online notary,<br>plainly explained.</h2></div><div>
<details><summary>Is an online notarization legal?</summary><p>Yes. The notary is commissioned for online notarization by their state and performs the act under that state's law. You can be anywhere while you sign.</p></details>
<details><summary>How is my identity verified?</summary><p>You photograph the front and back of your ID and take a short live selfie. The photos are compared to confirm you are the person on the ID, and the notary confirms it again on video. Where state law also requires identity questions, you answer a short quiz.</p></details>
<details><summary>What happens to my ID photos?</summary><p>They are used only to verify you for this notarization, kept private, and deleted on a fixed schedule. The notary keeps the journal and recording the law requires.</p></details>
<details><summary>¿Puedo notarizar en español?</summary><p>Sí. Avísenos y le asignamos un notario que hable español cuando haya uno disponible.</p></details>
<p class="muted"><a href="/notary/certificates">Sample notarial certificates</a> · <a href="/notary/terms">Terms of service</a> · <a href="/notary/privacy">Notary privacy policy</a></p>
</div></div></section>{CTA}"""

NOTARY_EMAIL = 'notary' + '@' + 'carcapitol.com'

NOTARY_TERMS = f'''<section class="page-head"><div class="wrap"><h1>Terms of service</h1><p>Insurance Capitol &amp; Notary online notarization. Effective December 19, 2026.</p></div></section>
<section class="section"><div class="wrap prose">
  <h2>Who we are</h2>
  <p>Insurance Capitol &amp; Notary is an online notarization platform operated by Mesa Motors LLC d/b/a Insurance Capitol, {ADDRESS} ("we", "us"). We provide the software, identity checks, video session, document storage and payment processing. Each notarial act is performed by an independent notary public who holds an active commission and online notary authorization from their state. The notary, not the platform, decides whether to perform a notarization and is responsible for it under their state's law.</p>
  <h2>Accounts</h2>
  <p>You must be at least 18 years old and give accurate information. Keep your password private; you are responsible for activity on your account. One account may hold several roles, such as signer, notary, insurance agent or administrator, and each role sees only what it needs.</p>
  <h2>Signers</h2>
  <ul>
    <li>You may only notarize documents you are entitled to sign, using your own valid, unexpired government photo ID.</li>
    <li>You must be signing willingly, understand the document, and not be under the influence of anything that affects your judgment.</li>
    <li>You must state truthfully where you are physically located during the session.</li>
    <li>When several people sign one document, each signer verifies their own identity with their own account. A signer may only invite people who have agreed to sign.</li>
    <li>You consent to identity verification using photos of your ID and a live video selfie, to any identity questions the notary's state requires, and to the audio and video recording of the session.</li>
    <li>The notary may refuse or stop a notarization at any time, including when identity cannot be confirmed, the signer appears confused or pressured, or the document is incomplete.</li>
  </ul>
  <h2>What a notarization is not</h2>
  <p>A notary confirms identity and willingness to sign. Neither the notary nor the platform reviews your document for legal effect, gives legal advice, or guarantees that a particular recipient will accept an online notarization. Ask the recipient first if you are unsure.</p>
  <h2>Fees and payment</h2>
  <p>The fee is shown before you upload and does not exceed the maximum allowed by the notary's state. When more than one person signs, the signer who starts the request pays the full fee, including each additional signer. Nothing is charged until the document is notarized; the finished document unlocks for download once payment is complete. Payments are processed by Stripe. Because the service has been performed once a document is notarized, fees are not refundable except where the notarization contains an error we or the notary caused, in which case we will correct it or refund the fee.</p>
  <h2>Notaries</h2>
  <ul>
    <li>Notaries apply through the platform and are approved by us after review of their commission, online notary authorization, electronic seal and digital certificate. We may suspend or remove a notary at any time.</li>
    <li>Notaries are independent contractors, not employees, and must keep their commission, bond, authorization, seal and certificate current and follow their state's law for every act.</li>
    <li>Notaries receive the share of each paid notarization stated in their approval, paid through Stripe to the bank account they connect. Notaries are responsible for their own taxes.</li>
    <li>The platform keeps the journal and session recording on the notary's behalf for the period the notary's state requires. Notaries may request copies at any time.</li>
  </ul>
  <h2>Acceptable use</h2>
  <p>Do not use the platform to commit fraud, impersonate anyone, notarize a document for someone who is not present, interfere with the service, or break any law. We may report suspected fraud to law enforcement and the notary's commissioning authority.</p>
  <h2>Records</h2>
  <p>We keep session recordings, journal entries and notarized documents as described in our <a href="/notary/privacy">notary privacy policy</a>, including for the retention periods state law requires. You may download your notarized document at any time while it is stored.</p>
  <h2>Limits of liability</h2>
  <p>The platform is provided as available. To the extent the law allows, our total liability for any claim relating to a notarization is limited to the fee you paid for it, and we are not liable for indirect or consequential losses, including a recipient's refusal to accept a document. Nothing here limits a notary's own duties or bond under state law.</p>
  <h2>Governing law</h2>
  <p>These terms are governed by Texas law. Disputes will be resolved in the state or federal courts located in El Paso County, Texas, except where the notary's state law requires otherwise.</p>
  <h2>Changes and contact</h2>
  <p>We may update these terms and will post the new effective date here. Questions: <a href="mailto:{NOTARY_EMAIL}">{NOTARY_EMAIL}</a>, <a href="{PHONE_HREF}">{PHONE}</a>, or {ADDRESS}.</p>
</div></section>'''

NOTARY_PRIVACY = f'''<section class="page-head"><div class="wrap"><h1>Notary privacy policy</h1><p>How Insurance Capitol &amp; Notary handles information for online notarizations. Effective December 19, 2026.</p></div></section>
<section class="section"><div class="wrap prose">
  <h2>What we collect</h2>
  <ul>
    <li><b>Account:</b> name, email address, phone number if you give one, and your sign-in details.</li>
    <li><b>Documents:</b> the files you upload, the signatures and marks placed on them, and the finished notarized document.</li>
    <li><b>Identity verification:</b> photos of the front and back of your ID, the data printed in your ID's barcode (name, address, date of birth, ID number and expiration), a short live video selfie, and the result of the face match and liveness check. In states that require it, the result of an identity quiz.</li>
    <li><b>Session:</b> the audio and video recording of your session with the notary, and the location you state.</li>
    <li><b>Other signers you add:</b> the name and email you enter for each one, shown back to you with their invitation link and to the notary on the day of the session.</li>
    <li><b>Notary journal:</b> the entry state law requires, including date, type of act, document title, your name and address, how you were identified (the type and issuer of your ID and its expiration date, never the ID number), where you were located, and the fee.</li>
    <li><b>Payments:</b> handled by Stripe. We receive the payment status and amount, never your full card number.</li>
    <li><b>Notaries:</b> commission details, seal image, signature, business address, and payout status. Bank and tax details are collected by Stripe, not by us.</li>
  </ul>
  <h2>How face matching works</h2>
  <p>The comparison between your ID photo and your selfie runs in your own browser. We store the match score and liveness result, not a biometric template. We do not use your face data for any purpose other than verifying you for the notarization you started.</p>
  <h2>How long we keep it</h2>
  <ul>
    <li>ID photos and selfie images: deleted automatically 30 days after the identity check.</li>
    <li>Session recordings and journal entries: kept for the period the notary's state requires, currently 5 years for Texas notaries and 10 years for Florida and Michigan notaries, then deleted.</li>
    <li>Notarized documents and account details: kept while your account is open so you can download them again, or until you ask us to delete them, except where the law requires us to keep a record.</li>
  </ul>
  <h2>Who sees it</h2>
  <p>The notary assigned to your session sees your document, ID photos and identity results for that session only. Our administrators see what they need to operate and audit the service. We share information with the service providers that run the platform: Supabase (database, storage and sign-in), Netlify (website hosting), Stripe (payments) and Google (email delivery), and with a state commissioning authority, court or law enforcement when the law requires. If you check the box asking about insurance, a licensed Insurance Capitol agent may contact you. We do not sell your information.</p>
  <h2>Security</h2>
  <p>Data is encrypted in transit and stored in private, access-controlled storage. Each account can reach only its own records. Notarized documents are digitally signed so any later change is detectable.</p>
  <h2>Your choices</h2>
  <p>You can ask for a copy of your information, a correction, or deletion of anything the law does not require us to keep. Write to <a href="mailto:{NOTARY_EMAIL}">{NOTARY_EMAIL}</a> from the email on your account.</p>
  <h2>Contact</h2>
  <p>Insurance Capitol &amp; Notary, {ADDRESS}. <a href="{PHONE_HREF}">{PHONE}</a>. See also our <a href="/notary/terms">terms of service</a> and our <a href="/privacy">insurance privacy policy</a>.</p>
</div></section>'''

SOS_SAMPLES_URL = 'https://www.sos.texas.gov/sites/default/files/form-library/documents/edinfo-sample-forms-9-19.pdf'

def _cert(title, body):
    return (f'<article class="coverage-card cert-sample"><h3>{title}</h3>'
            f'<p class="cert-venue">State of Texas<br>County of ________</p><p>{body}</p>'
            '<p class="cert-sign">(Seal) ____________________<br>Notary Public&#39;s Signature</p></article>')

NOTARY_CERTS = f'''<section class="page-head"><div class="wrap"><h1>Texas sample notarial certificates</h1><p>If your document does not include notary wording, choose the certificate that fits. These are the sample forms published by the Texas Secretary of State.</p></div></section>
<section class="section"><div class="wrap">
  <div class="note-box"><p><b>Your notary cannot choose for you.</b> Selecting a certificate is a legal decision. If you are not sure which one you need, ask the person or office that requested the document, or an attorney. When your document already has notary wording, pick the one below that matches it.</p></div>
  <div class="cert-grid">
    {_cert('Acknowledgment: signing for yourself', 'This instrument was acknowledged before me on (date) by (name of person acknowledging).')}
    {_cert('Acknowledgment: attorney-in-fact', 'This instrument was acknowledged before me on (date) by (name of attorney-in-fact) as attorney-in-fact on behalf of (name of principal).')}
    {_cert('Acknowledgment: corporation', 'This instrument was acknowledged before me on (date) by (name of officer), (title of officer) of (name of corporation acknowledging), a (state of incorporation) corporation, on behalf of said corporation.')}
    {_cert('Acknowledgment: limited liability company', 'This instrument was acknowledged before me on (date) by (name of acknowledging member, manager, authorized officer, or agent) a (member, manager, authorized officer, or agent) of (name of limited liability company), a limited liability company.')}
    {_cert('Acknowledgment: partnership', 'This instrument was acknowledged before me on (date) by (name of acknowledging partner, partners, authorized officer, or agent), (partner(s), authorized officer, or agent) on behalf of (name of partnership), a partnership.')}
    {_cert('Acknowledgment: trustee, executor, guardian or other representative', 'This instrument was acknowledged before me on (date) by (name of representative) as (title of representative) of (name of entity or person represented).')}
    {_cert('Jurat', 'Sworn to and subscribed before me on the ____ day of ________, (year), by (name of signer).')}
    {_cert('Verification', 'Before me, a notary public, on this day personally appeared ________, known to me to be the person whose name is subscribed to the foregoing document and, being by me first duly sworn, declared that the statements therein contained are true and correct.')}
  </div>
  <p class="muted">For an online notarization, the certificate also states that the notarial act was performed by means of audio-video communication. Source: <a href="{SOS_SAMPLES_URL}" rel="noopener">Texas Secretary of State, Sample Forms (PDF)</a>.</p>
  <p><a class="btn btn-accent" href="{NOTARY_APP}#/start">Start a notarization</a></p>
</div></section>'''

NOT_FOUND = f'''<section class="section">
  <div class="wrap prose">
    <h1>That page is not here.</h1>
    <p class="lead">The address may be old. The pages below cover everything on the site, or call <a href="{PHONE_HREF}">{PHONE}</a>.</p>
    <p><a class="btn btn-primary" href="/">Home</a> <a class="btn btn-outline" href="/#quote">Request a quote</a> <a class="btn btn-outline" href="/customer-service">Customer service</a></p>
  </div>
</section>'''


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    for name in os.listdir(SRC):
        shutil.copy2(os.path.join(SRC, name), os.path.join(OUT, name))

    page('index.html', 'Insurance Capitol | Insurance, bonds and notary in one place',
         'Insurance, bonds and notary in one place. Independent agency in El Paso writing auto, SR-22, home, commercial and trucking coverage in Texas, New Mexico and California, plus surety bonds and online notarization.',
         INDEX.replace('value="Auto"', 'value="Auto" checked', 1))
    page('auto.html', 'Auto insurance in El Paso | Insurance Capitol',
         'Auto insurance for every driving record: no prior coverage, SR-22, foreign license, financed vehicles. Coverage options in Texas, New Mexico and California.',
         AUTO.replace('value="Auto"', 'value="Auto" checked', 1))
    page('home-insurance.html', 'Home, renters and condo insurance | Insurance Capitol',
         'Homeowners, renters and condo insurance in El Paso and across Texas, bundled with auto. Lender requirements handled before closing.',
         HOME.replace('value="Home or renters"', 'value="Home or renters" checked', 1))
    page('commercial.html', 'Commercial insurance | Insurance Capitol',
         'Commercial auto, general liability, garage liability and dealer open lot coverage for small businesses and dealerships in Texas and New Mexico.',
         COMMERCIAL.replace('value="Commercial"', 'value="Commercial" checked', 1))
    page('trucking.html', 'Commercial trucking insurance | Insurance Capitol',
         'Trucking insurance for motor carriers and owner-operators in Texas and New Mexico: auto liability with MCS-90 and BMC-91X filings, motor truck cargo, physical damage, non-trucking liability.',
         TRUCKING)
    page('apply/index.html', 'Start an application | Insurance Capitol',
         'Online insurance applications for personal auto, home, commercial auto, commercial trucking and general liability. Delivered to our El Paso office the moment you submit.',
         render_index(PHONE_HREF, PHONE), active='apply/index.html', path='/apply')
    for app in APPLICATIONS:
        page(app['file'], f"{app['title']} | Insurance Capitol", app['intro'],
             render_application(app, PHONE, PHONE_HREF), active='apply/index.html', path=app['path'])
    page('notary.html', 'Online notary and surety bonds | Insurance Capitol & Notary',
         'Get documents notarized online with a commissioned notary on live video, plus license, permit, contract, notary and title bonds. Insurance, bonds and notary all in one place.',
         NOTARY)
    page('dealers.html', 'For dealerships | Insurance Capitol and RunTorque',
         'Insurance Capitol is the licensed agency on the insurance step of the RunTorque dealer-to-lender platform. Coverage bound before delivery, proof returned to dealer and lender.',
         DEALERS)
    page('customer-service.html', 'Customer service | Insurance Capitol',
         'ID cards, payments, policy changes and claims for Insurance Capitol customers. Carrier service and claims numbers.',
         SERVICE)
    page('contact.html', 'Contact Insurance Capitol | El Paso, TX',
         'Insurance Capitol, 6354 N Mesa St, El Paso, TX 79912. Call or text 915-760-4411. Hablamos español.',
         CONTACT)
    page('thank-you.html', 'Thank you | Insurance Capitol', 'Your request was received.', THANKS, active='index.html')
    page('privacy.html', 'Privacy | Insurance Capitol', 'How Insurance Capitol handles your information.', PRIVACY, active='index.html')
    page('notary/terms.html', 'Terms of service | Insurance Capitol & Notary',
         'Terms of service for online notarization through Insurance Capitol & Notary.', NOTARY_TERMS, active='notary.html', path='/notary/terms')
    page('notary/certificates.html', 'Texas sample notarial certificates | Insurance Capitol & Notary',
         'The Texas Secretary of State sample notarial certificates, to choose from when a document has no notary wording.',
         NOTARY_CERTS, active='notary.html', path='/notary/certificates')
    page('notary/privacy.html', 'Notary privacy policy | Insurance Capitol & Notary',
         'How Insurance Capitol & Notary handles documents, identity verification, recordings and payments.', NOTARY_PRIVACY, active='notary.html', path='/notary/privacy')
    page('404.html', 'Page not found | Insurance Capitol', 'Page not found.', NOT_FOUND, active='index.html', path='/404')

    pages = ['', 'auto', 'home-insurance', 'commercial', 'trucking', 'notary', 'dealers', 'customer-service', 'contact', 'privacy', 'notary/terms', 'notary/privacy', 'notary/certificates', 'apply']
    pages += [app['path'].lstrip('/') for app in APPLICATIONS]
    with open(os.path.join(OUT, 'sitemap.xml'), 'w') as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for p in pages:
            f.write(f'  <url><loc>{SITE}/{p}</loc></url>\n')
        f.write('</urlset>\n')
    total = sum(len(files) for _, _, files in os.walk(OUT))
    print('built', total, 'files in', OUT)


if __name__ == '__main__':
    main()
