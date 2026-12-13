// Turns raw OpenStreetMap / Google results into one business shape:
// { id, name, lat, lon, group, industry, services[], address, phone, website, email,
//   hours, rating, reviews, summary, social, source, mapsUrl }

export const GROUPS = {
  home:   { label: 'Home services' },
  food:   { label: 'Food & drink' },
  retail: { label: 'Retail' },
  health: { label: 'Health' },
  beauty: { label: 'Beauty & wellness' },
  fitness:{ label: 'Fitness & leisure' },
  pro:    { label: 'Professional' },
  auto:   { label: 'Automotive' },
  edu:    { label: 'Education' },
  stay:   { label: 'Hospitality' },
  other:  { label: 'Other' },
};

const S = (s) => s.split('|');
// "key=value": [group, industry label, services]
const INFO = {
  // ---- home services ----
  'craft=plumber': ['home', 'Plumbing', S('Leak repair|Pipe installation|Toilet & basin fixing|Water heater install')],
  'craft=electrician': ['home', 'Electrical', S('Wiring|Lighting install|Power trip repair|DB box upgrades')],
  'craft=hvac': ['home', 'Air-con & HVAC', S('Aircon servicing|Chemical wash|Installation|Gas top-up')],
  'craft=carpenter': ['home', 'Carpentry', S('Built-in cabinets|Wardrobes|Furniture repair|Custom joinery')],
  'craft=painter': ['home', 'Painting', S('Interior painting|Exterior painting|Feature walls|Touch-ups')],
  'craft=roofer': ['home', 'Roofing', S('Roof repair|Waterproofing|Gutter cleaning')],
  'craft=tiler': ['home', 'Tiling', S('Floor tiling|Wall tiling|Regrouting|Hacking')],
  'craft=floorer': ['home', 'Flooring', S('Vinyl flooring|Parquet|Floor polishing')],
  'craft=plasterer': ['home', 'Plastering', S('Ceiling works|Partition walls|Plaster repair')],
  'craft=glaziery': ['home', 'Glass & glazing', S('Glass doors|Shower screens|Window glass replacement')],
  'craft=window_construction': ['home', 'Windows & grilles', S('Window installation|Grilles|Window repair')],
  'craft=locksmith': ['home', 'Locksmith', S('Lockout help|Lock change|Digital locks|Key cutting')],
  'craft=key_cutter': ['home', 'Key cutting', S('Key duplication|Lock change')],
  'craft=gardener': ['home', 'Landscaping', S('Garden maintenance|Landscape design|Tree pruning')],
  'craft=builder': ['home', 'Building contractor', S('Renovation|Construction|A&A works')],
  'craft=handyman': ['home', 'Handyman', S('Small repairs|Furniture assembly|Fixtures install')],
  'craft=upholsterer': ['home', 'Upholstery', S('Sofa reupholstery|Cushion making|Leather repair')],
  'craft=cleaning': ['home', 'Cleaning', S('Home cleaning|Move-in/out cleaning|Deep cleaning')],
  'craft=pest_control': ['home', 'Pest control', S('Termite treatment|Cockroach & ant control|Fogging')],
  'craft=metal_construction': ['home', 'Metalworks', S('Gates|Railings|Welding')],
  'craft=interior_work': ['home', 'Interior works', S('Renovation|Carpentry|Partitioning')],
  'craft=insulation': ['home', 'Insulation', S('Roof insulation|Soundproofing')],
  'craft=electronics_repair': ['home', 'Electronics repair', S('Appliance repair|TV repair|Phone repair')],
  'craft=tailor': ['retail', 'Tailor', S('Alterations|Custom suits|Repairs')],
  'craft=shoemaker': ['retail', 'Shoe repair', S('Resoling|Shoe repair|Bag repair')],
  'craft=photographer': ['pro', 'Photography', S('Portraits|Events|Product shoots')],
  'craft=caterer': ['food', 'Catering', S('Event catering|Buffets|Corporate meals')],
  'craft=confectionery': ['food', 'Confectionery', S('Cakes|Pastries|Custom orders')],
  'shop=hardware': ['home', 'Hardware store', S('Tools|Plumbing parts|Electrical supplies|Paint')],
  'shop=doityourself': ['home', 'DIY & home improvement', S('Tools|Building materials|Home fixtures')],
  'shop=paint': ['home', 'Paint shop', S('Paints|Colour matching|Painting supplies')],
  'shop=curtain': ['home', 'Curtains & blinds', S('Custom curtains|Blinds|Measurement & install')],
  'shop=flooring': ['home', 'Flooring shop', S('Vinyl|Laminate|Installation')],
  'shop=tiles': ['home', 'Tiles shop', S('Floor tiles|Wall tiles|Installation')],
  'shop=kitchen': ['home', 'Kitchen design', S('Kitchen cabinets|Countertops|Installation')],
  'shop=bathroom_furnishing': ['home', 'Bathroom fittings', S('Sanitary ware|Showers|Installation')],
  'shop=furniture': ['home', 'Furniture store', S('Furniture|Delivery|Custom orders')],
  'shop=interior_decoration': ['home', 'Interior design', S('Interior design|Renovation|Styling')],
  'shop=lighting': ['home', 'Lighting store', S('Lights|Fans|Installation')],
  'shop=appliance': ['home', 'Home appliances', S('Appliances|Delivery|Installation')],
  'shop=locksmith': ['home', 'Locksmith', S('Lockout help|Lock change|Digital locks')],
  'shop=glaziery': ['home', 'Glass & glazing', S('Glass doors|Mirrors|Shower screens')],
  'shop=houseware': ['home', 'Houseware', S('Kitchenware|Home goods')],
  'shop=bed': ['home', 'Mattress & bedding', S('Mattresses|Bed frames|Bedding')],
  'shop=garden_centre': ['home', 'Garden centre', S('Plants|Pots|Landscaping')],
  'shop=dry_cleaning': ['home', 'Dry cleaning', S('Dry cleaning|Ironing|Curtain cleaning')],
  'shop=laundry': ['home', 'Laundry', S('Wash & fold|Self-service laundry|Pickup & delivery')],
  'shop=security': ['home', 'Security systems', S('CCTV|Alarms|Digital locks')],
  'shop=trade': ['home', 'Trade supplies', S('Building materials|Trade supplies')],
  'office=construction_company': ['home', 'Construction company', S('Renovation|Construction|Project management')],
  'office=moving_company': ['home', 'Movers', S('House moving|Office moving|Disposal')],
  'office=cleaning': ['home', 'Cleaning company', S('Office cleaning|Home cleaning')],
  'office=property_management': ['home', 'Property management', S('Property management|Maintenance')],
  // ---- food ----
  'amenity=restaurant': ['food', 'Restaurant', S('Dine-in|Takeaway')],
  'amenity=cafe': ['food', 'Café', S('Coffee|Light bites|Dine-in')],
  'amenity=fast_food': ['food', 'Fast food', S('Takeaway|Quick meals')],
  'amenity=bar': ['food', 'Bar', S('Drinks|Bar bites')],
  'amenity=pub': ['food', 'Pub', S('Drinks|Food')],
  'amenity=food_court': ['food', 'Food court', S('Multiple food stalls')],
  'amenity=ice_cream': ['food', 'Ice cream', S('Ice cream|Desserts')],
  'amenity=nightclub': ['food', 'Nightclub', S('Nightlife|Events')],
  'shop=bakery': ['food', 'Bakery', S('Bread|Cakes|Pastries')],
  'shop=pastry': ['food', 'Pastry shop', S('Cakes|Pastries|Custom orders')],
  'shop=confectionery': ['food', 'Confectionery', S('Sweets|Gifts')],
  'shop=beverages': ['food', 'Beverages', S('Drinks|Bubble tea')],
  'shop=alcohol': ['food', 'Liquor store', S('Wine|Spirits|Beer')],
  'shop=wine': ['food', 'Wine shop', S('Wine|Tasting')],
  'shop=coffee': ['food', 'Coffee shop', S('Coffee beans|Equipment')],
  'shop=tea': ['food', 'Tea shop', S('Tea|Tea ware')],
  'shop=butcher': ['food', 'Butcher', S('Fresh meat|Custom cuts')],
  'shop=seafood': ['food', 'Seafood', S('Fresh seafood')],
  'shop=greengrocer': ['food', 'Greengrocer', S('Fruit|Vegetables')],
  'shop=deli': ['food', 'Deli', S('Cold cuts|Cheese|Sandwiches')],
  // ---- health ----
  'amenity=dentist': ['health', 'Dental clinic', S('Check-ups|Scaling & polishing|Braces|Implants')],
  'amenity=doctors': ['health', 'GP clinic', S('Consultations|Vaccinations|Health screening')],
  'amenity=clinic': ['health', 'Clinic', S('Consultations|Treatments')],
  'amenity=veterinary': ['health', 'Vet clinic', S('Pet check-ups|Vaccinations|Surgery')],
  'amenity=pharmacy': ['health', 'Pharmacy', S('Medicines|Health products')],
  'shop=chemist': ['health', 'Pharmacy & personal care', S('Health products|Toiletries')],
  'shop=optician': ['health', 'Optician', S('Eye tests|Glasses|Contact lenses')],
  'shop=hearing_aids': ['health', 'Hearing aids', S('Hearing tests|Hearing aids')],
  'shop=medical_supply': ['health', 'Medical supplies', S('Mobility aids|Medical equipment')],
  'healthcare=physiotherapist': ['health', 'Physiotherapy', S('Sports injury|Rehab|Back & neck pain')],
  'healthcare=alternative': ['health', 'TCM & alternative', S('Acupuncture|Herbal medicine|Tui na')],
  'healthcare=psychotherapist': ['health', 'Therapy & counselling', S('Counselling|Therapy sessions')],
  // ---- beauty ----
  'shop=hairdresser': ['beauty', 'Hair salon', S('Haircuts|Colouring|Treatments')],
  'shop=beauty': ['beauty', 'Beauty salon', S('Facials|Lashes|Brows')],
  'shop=massage': ['beauty', 'Massage', S('Body massage|Foot reflexology')],
  'shop=cosmetics': ['beauty', 'Cosmetics', S('Skincare|Makeup')],
  'shop=perfumery': ['beauty', 'Perfumery', S('Fragrances')],
  'shop=tattoo': ['beauty', 'Tattoo studio', S('Tattoos|Piercing')],
  'shop=nails': ['beauty', 'Nail salon', S('Manicure|Pedicure|Gel nails')],
  'leisure=spa': ['beauty', 'Spa', S('Massage|Facials|Body treatments')],
  // ---- fitness ----
  'leisure=fitness_centre': ['fitness', 'Gym', S('Memberships|Personal training|Classes')],
  'leisure=sports_centre': ['fitness', 'Sports centre', S('Classes|Court booking')],
  'leisure=dance': ['fitness', 'Dance studio', S('Dance classes|Studio rental')],
  'leisure=escape_game': ['fitness', 'Escape room', S('Escape games|Team building')],
  'leisure=amusement_arcade': ['fitness', 'Arcade', S('Games|Parties')],
  'shop=sports': ['retail', 'Sports store', S('Sports gear|Apparel')],
  'shop=bicycle': ['retail', 'Bicycle shop', S('Bikes|Repairs|Accessories')],
  // ---- professional ----
  'office=lawyer': ['pro', 'Law firm', S('Legal advice|Conveyancing|Litigation')],
  'office=accountant': ['pro', 'Accounting', S('Bookkeeping|Tax filing|Audit')],
  'office=estate_agent': ['pro', 'Real estate agency', S('Property sales|Rentals|Valuation')],
  'office=insurance': ['pro', 'Insurance', S('Life|Health|Property insurance')],
  'office=financial': ['pro', 'Financial services', S('Financial planning|Investments')],
  'office=financial_advisor': ['pro', 'Financial advisor', S('Financial planning|Insurance')],
  'office=architect': ['pro', 'Architecture', S('Building design|Planning submissions')],
  'office=consulting': ['pro', 'Consulting', S('Business consulting')],
  'office=it': ['pro', 'IT services', S('IT support|Software|Networking')],
  'office=employment_agency': ['pro', 'Employment agency', S('Recruitment|Maid agency|Staffing')],
  'office=travel_agent': ['pro', 'Travel agency', S('Tours|Flights|Packages')],
  'office=advertising_agency': ['pro', 'Advertising agency', S('Marketing|Branding|Ads')],
  'office=company': ['pro', 'Company office', S('Business services')],
  'office=tax_advisor': ['pro', 'Tax advisor', S('Tax filing|Tax planning')],
  'office=notary': ['pro', 'Notary', S('Notarisation|Document certification')],
  'office=coworking': ['pro', 'Coworking', S('Hot desks|Private offices|Meeting rooms')],
  'amenity=coworking_space': ['pro', 'Coworking', S('Hot desks|Private offices|Meeting rooms')],
  'amenity=studio': ['pro', 'Studio', S('Recording|Production')],
  'amenity=events_venue': ['pro', 'Events venue', S('Venue hire|Events')],
  'shop=travel_agency': ['pro', 'Travel agency', S('Tours|Flights|Packages')],
  'shop=copyshop': ['pro', 'Printing', S('Printing|Copying|Name cards')],
  'shop=photo': ['pro', 'Photo studio', S('Passport photos|Printing')],
  'shop=funeral_directors': ['pro', 'Funeral services', S('Funeral arrangements')],
  'shop=pawnbroker': ['pro', 'Pawnshop', S('Pawn loans|Jewellery')],
  'shop=money_lender': ['pro', 'Money lender', S('Personal loans')],
  // ---- automotive ----
  'shop=car_repair': ['auto', 'Car workshop', S('Servicing|Repairs|Diagnostics')],
  'shop=car': ['auto', 'Car dealer', S('New & used cars|Trade-ins|Financing')],
  'shop=car_parts': ['auto', 'Car parts', S('Parts|Accessories')],
  'shop=tyres': ['auto', 'Tyre shop', S('Tyres|Alignment|Balancing')],
  'shop=motorcycle': ['auto', 'Motorcycle shop', S('Bikes|Servicing|Parts')],
  'amenity=car_wash': ['auto', 'Car wash', S('Car wash|Detailing|Polishing')],
  'amenity=car_rental': ['auto', 'Car rental', S('Car rental|Leasing')],
  'amenity=vehicle_inspection': ['auto', 'Vehicle inspection', S('Inspections')],
  // ---- education ----
  'amenity=kindergarten': ['edu', 'Preschool', S('Preschool|Childcare')],
  'amenity=childcare': ['edu', 'Childcare', S('Infant care|Childcare')],
  'amenity=driving_school': ['edu', 'Driving school', S('Driving lessons')],
  'amenity=language_school': ['edu', 'Language school', S('Language classes')],
  'amenity=music_school': ['edu', 'Music school', S('Music lessons')],
  'amenity=prep_school': ['edu', 'Tuition centre', S('Tuition|Exam prep')],
  'amenity=training': ['edu', 'Training centre', S('Courses|Workshops')],
  'office=educational_institution': ['edu', 'Education provider', S('Courses|Tuition')],
  // ---- hospitality ----
  'tourism=hotel': ['stay', 'Hotel', S('Rooms|Events')],
  'tourism=hostel': ['stay', 'Hostel', S('Dorms|Private rooms')],
  'tourism=guest_house': ['stay', 'Guest house', S('Rooms')],
  'tourism=apartment': ['stay', 'Serviced apartment', S('Short & long stays')],
};

const RETAIL_DEFAULT = ['retail', null, ['Retail sales']];
const pretty = (v) => v.replace(/[_;]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function classifyOsm(t) {
  for (const k of ['craft', 'healthcare', 'amenity', 'leisure', 'tourism', 'shop', 'office']) {
    const v = t[k];
    if (!v) continue;
    const hit = INFO[`${k}=${v}`];
    if (hit) return hit;
    if (v === 'yes') {
      if (k === 'shop') return ['retail', 'Shop', RETAIL_DEFAULT[2]];
      if (k === 'office') return ['pro', 'Office', ['Business services']];
      if (k === 'craft') return ['home', 'Trade business', ['Trade services']];
      continue;
    }
    if (k === 'shop') return ['retail', pretty(v) + ' shop', RETAIL_DEFAULT[2]];
    if (k === 'craft') return ['home', pretty(v), [pretty(v)]];
    if (k === 'office') return ['pro', pretty(v), ['Business services']];
    if (k === 'healthcare') return ['health', pretty(v), ['Healthcare']];
  }
  if (t.beauty) return ['beauty', 'Beauty: ' + pretty(t.beauty), ['Beauty services']];
  return ['other', 'Business', []];
}

function osmAddress(t) {
  if (t['addr:full']) return t['addr:full'];
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const unit = t['addr:unit'] ? '#' + t['addr:unit'].replace(/^#/, '') : '';
  return [t['addr:housename'], street, unit, t['addr:postcode'] && 'S' + t['addr:postcode']].filter(Boolean).join(', ');
}

const fixUrl = (u) => (!u ? '' : /^https?:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, ''));

export function normalizeOsm(el) {
  const t = el.tags || {};
  const [group, industry, services] = classifyOsm(t);
  const extra = [];
  if (t.cuisine) extra.push(...t.cuisine.split(';').slice(0, 3).map((c) => pretty(c) + ' cuisine'));
  if (t.delivery === 'yes') extra.push('Delivery');
  if (t.takeaway === 'yes' && !services.includes('Takeaway')) extra.push('Takeaway');
  const site = fixUrl(t.website || t['contact:website'] || t.url);
  return {
    id: el.id, source: 'osm', name: t.name, lat: el.lat, lon: el.lon,
    group, industry: industry || 'Shop', services: [...services, ...extra].slice(0, 6),
    address: osmAddress(t), phone: t.phone || t['contact:phone'] || '',
    website: site, email: t.email || t['contact:email'] || '',
    hours: t.opening_hours || '', brand: t.brand || '',
    social: { facebook: t['contact:facebook'] || '', instagram: t['contact:instagram'] || '' },
    summary: t.description || '', rating: null, reviews: null,
    mapsUrl: `https://www.google.com/maps/search/${encodeURIComponent(t.name + ' ' + (osmAddress(t) || ''))}/@${el.lat},${el.lon},18z`,
  };
}

// Google primary types -> our groups
const G_GROUP = {
  plumber: 'home', electrician: 'home', roofing_contractor: 'home', painter: 'home', locksmith: 'home', moving_company: 'home',
  general_contractor: 'home', home_improvement_store: 'home', hardware_store: 'home', furniture_store: 'home', home_goods_store: 'home',
  laundry: 'home', storage: 'home',
  restaurant: 'food', cafe: 'food', bakery: 'food', bar: 'food', meal_takeaway: 'food', meal_delivery: 'food',
  dentist: 'health', doctor: 'health', physiotherapist: 'health', pharmacy: 'health', veterinary_care: 'health', hospital: 'health',
  beauty_salon: 'beauty', hair_care: 'beauty', hair_salon: 'beauty', nail_salon: 'beauty', spa: 'beauty', massage: 'beauty', gym: 'fitness',
  lawyer: 'pro', accounting: 'pro', real_estate_agency: 'pro', insurance_agency: 'pro', travel_agency: 'pro',
  car_repair: 'auto', car_wash: 'auto', car_dealer: 'auto', preschool: 'edu', child_care_agency: 'edu',
};
const G_SERVICES = {
  plumber: S('Leak repair|Pipe installation|Toilet & basin fixing'), electrician: S('Wiring|Lighting install|Power trip repair'),
  roofing_contractor: S('Roof repair|Waterproofing'), painter: S('Interior painting|Exterior painting'),
  locksmith: S('Lockout help|Lock change|Digital locks'), moving_company: S('House moving|Office moving|Disposal'),
  general_contractor: S('Renovation|A&A works|Project management'), laundry: S('Wash & fold|Dry cleaning'),
  dentist: S('Check-ups|Scaling & polishing|Braces'), doctor: S('Consultations|Vaccinations'),
  physiotherapist: S('Sports injury|Rehab'), beauty_salon: S('Facials|Lashes|Brows'), hair_salon: S('Haircuts|Colouring'),
  hair_care: S('Haircuts|Colouring'), nail_salon: S('Manicure|Pedicure'), spa: S('Massage|Facials'), gym: S('Memberships|Personal training'),
  car_repair: S('Servicing|Repairs'), car_wash: S('Car wash|Detailing'), accounting: S('Bookkeeping|Tax filing'),
  lawyer: S('Legal advice|Conveyancing'), real_estate_agency: S('Property sales|Rentals'),
};

export function normalizeGoogle(p) {
  const type = p.primaryType || (p.types || [])[0] || '';
  return {
    id: 'g/' + p.id, source: 'google', name: p.displayName?.text || 'Unnamed',
    lat: p.location?.latitude, lon: p.location?.longitude,
    group: G_GROUP[type] || p._group || 'other',
    industry: p.primaryTypeDisplayName?.text || pretty(type || 'business'),
    services: G_SERVICES[type] || (p.types || []).filter((x) => !['point_of_interest', 'establishment', 'store', 'food'].includes(x)).slice(0, 4).map(pretty),
    address: p.formattedAddress || '', phone: p.nationalPhoneNumber || '', website: p.websiteUri || '', email: '',
    hours: (p.regularOpeningHours?.weekdayDescriptions || []).join('; '), brand: '',
    social: {}, summary: p.editorialSummary?.text || '',
    rating: p.rating ?? null, reviews: p.userRatingCount ?? null, closed: p.businessStatus && p.businessStatus !== 'OPERATIONAL',
    mapsUrl: p.googleMapsUri || '',
  };
}

export function haversine(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function circlePolygon(lon, lat, radiusM, steps = 96) {
  const coords = [];
  const dLat = radiusM / 111320, dLon = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return coords;
}
