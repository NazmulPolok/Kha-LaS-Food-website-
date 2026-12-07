"""Security regression tests. Uses an in-memory SQLite database, never the real one.

Run from the project root: .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import os
import sys
import unittest
from pathlib import Path

# Set before importing the app: load_dotenv() does not override existing variables.
os.environ["DATABASE_URL"] = "postgresql+psycopg://test:test@127.0.0.1:1/test"
os.environ["JWT_SECRET_KEY"] = "test-only-jwt-key-" + "j" * 32
os.environ["EMAIL_HASH_SECRET"] = "test-only-email-key-" + "e" * 32
os.environ["ADMIN_EMAILS"] = ""
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend import main

EMAIL = "creator@example.com"
BREAKOUT = 'x" onerror="alert(1)'


def cart(**changes):
    data = {"id": "cart_abc_1", "name": "Test cart", "lat": 23.7, "lng": 90.4}
    data.update(changes)
    return main.CartPayload(**data)


def ad(**changes):
    data = {"id": "ad-1", "spot_name": "Test cart", "headline": "Offer"}
    data.update(changes)
    return main.AdPayload(**data)


class ListingInput(unittest.TestCase):
    def test_rejects_unsafe_photos(self):
        for value in (BREAKOUT, "https://example.com/a.jpg" + BREAKOUT, "javascript:alert(1)",
                      "data:text/html;base64,PGI+", "data:image/svg+xml;base64,PHN2Zz4="):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                cart(photos=[value])

    def test_accepts_real_photos(self):
        cart(photos=["https://images.unsplash.com/photo-1?w=800&auto=format&q=80",
                     "http://example.com/a.png",
                     "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
                     "data:image/webp;base64,UklGRg=="])

    def test_rejects_unsafe_id_and_price(self):
        for changes in ({"id": '"><img src=x>'}, {"id": "a b"}, {"price": "<svg onload=a()>"}):
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                cart(**changes)

    def test_accepts_ids_and_prices_the_app_creates(self):
        for cart_id in ("s1", "cart_lx3k_9fa2", "user_spot_1765100000000"):
            cart(id=cart_id)
        for price in ("৳", "৳৳", "৳৳৳", "৳৳৳৳"):
            cart(price=price)


class AdInput(unittest.TestCase):
    def test_rejects_unknown_preset(self):
        with self.assertRaises(ValidationError):
            ad(preset='"><svg onload=eval(name)>')

    def test_accepts_the_six_presets(self):
        for preset in ("fire", "gold", "neon", "emerald", "crimson", "deshi"):
            ad(preset=preset)


class PublicResponses(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        main.Base.metadata.create_all(engine)
        self.db = Session(engine, expire_on_commit=False)
        self.addCleanup(self.db.close)
        self.owner = main.User(email_hash=main.email_digest(EMAIL), email=EMAIL,
                               password_hash="unused", name="creator")
        self.db.add(self.owner)
        self.db.commit()
        main.save_cart("cart_abc_1", cart(), user=self.owner, db=self.db)

    def test_listings_do_not_expose_creator_email(self):
        rows = main.list_carts(db=self.db, user=None)
        self.assertNotIn(EMAIL, str(rows))
        self.assertNotIn("creator_email", rows[0])

    def test_owner_is_still_recognised(self):
        self.assertTrue(main.list_carts(db=self.db, user=self.owner)[0]["is_mine"])

    def test_public_ads_do_not_identify_the_creator(self):
        main.create_ad(ad(), user=self.owner, db=self.db)
        stored = self.db.get(main.AdCampaign, "ad-1")
        main.place_ad(self.db, stored, main.datetime.now(main.timezone.utc))
        self.db.commit()
        item = main.list_ads(user=None, db=self.db)["ads"][0]
        self.assertNotIn("creatorEmail", item)
        self.assertNotIn("creatorName", item)


if __name__ == "__main__":
    unittest.main()
