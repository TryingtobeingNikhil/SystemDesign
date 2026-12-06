import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'parts-compatibility',
  title: 'Design parts compatibility for an e-commerce site',
  summary: 'Tell shoppers whether a part fits their exact vehicle, using messy fitment data from hundreds of suppliers.',
  difficulty: 'Intermediate',
  minutes: 35,
  topic: 'Storage & data modeling',
  skills: ['Data modeling', 'Search indexing', 'Batch processing', 'Caching', 'API design'],
  prompt: {
    context: 'Shoppers on an auto parts site choose their car (year, make, model, trim, engine) and expect every product to say "Fits your 2016 Civic EX 1.5L" or "Does not fit". The catalog comes from hundreds of suppliers, each describing compatible vehicles in its own format and naming.',
    requirements: [
      'Shoppers save a vehicle and see a fits, does not fit, or unknown badge on every product page and search result.',
      'Browse and search a category filtered to parts that fit the selected vehicle, with price sorting and facets.',
      'Ingest supplier fitment feeds (weekly full files and daily changes) and map their vehicle names to one canonical vehicle catalog.',
      'Show the conditions behind an answer, for example "rear axle only" or "with disc brakes".',
    ],
    constraints: [
      '150,000 canonical vehicle configurations; 20 million parts from 800 suppliers.',
      'About 2 billion part-to-vehicle fitment pairs once supplier rules are expanded.',
      '20,000 product and search page views per second at peak; each needs fit answers for up to 48 parts, adding under 50 ms.',
      'Full supplier files are up to 5 GB; corrected fitment must be live within 24 hours.',
      'A wrong "fits" causes a costly return; "unknown" is acceptable when the data is unclear.',
    ],
    outOfScope: ['Checkout, pricing and stock levels', 'Decoding vehicle identification numbers (assume a service returns a vehicle configuration id)', 'Reviews', 'Recommending alternative parts'],
  },
  followUps: [
    { question: 'Supplier A writes "Chevy Silverado 1500 LT 5.3" and supplier B "Chevrolet Silverado 1500 (LT) V8 5.3L". How do both map to the same vehicle, and what happens when you are not sure?' },
    { question: 'A search for brake pads that fit one vehicle must be sorted by price with facets. Where does the fitment filter run?' },
    { question: 'Many parts fit "all 2010-2018 Corollas". Do you store expanded pairs or ranges, and how does that choice affect reads and writes?' },
    { question: 'A supplier sends a bad file that marks 300,000 parts as fitting every truck. How do you stop it from going live, and how do you roll back if it does?' },
    { question: 'The site expands to phone cases and laptop batteries. What in your data model is car-specific, and what carries over?' },
  ],
  related: ['marketplace-listings', 'search-autocomplete', 'sort-large-dataset'],
};

export default question;
